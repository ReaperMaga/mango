//! Read only the saved thumbnail at the start of a local Blender file. No scene
//! loading, rendering, Python or external helpers. Unknown formats have no preview.
//! Layout: Blender's scripts/modules/_blendfile_header.py and blendthumb_extract.cc.

use base64::Engine as _;
use std::io::{BufReader, Read};
use std::path::Path;

const LIMIT: u64 = 8 * 1024 * 1024;

#[tauri::command]
pub async fn fs_blend_thumbnail(root: String, file: String) -> Result<Option<String>, String> {
    crate::git::blocking(move || {
        if root.starts_with("env://") || !is_blend(Path::new(&file)) {
            return Ok(None);
        }
        let (_, target) = crate::files::resolve(&root, &file)?;
        if !is_blend(&target) || !target.is_file() {
            return Ok(None);
        }
        let input = std::fs::File::open(target).map_err(|e| format!("Could not read {file}: {e}"))?;
        Ok(thumbnail(input).map(|png| base64::engine::general_purpose::STANDARD.encode(png)))
    })
    .await
}

fn is_blend(path: &Path) -> bool {
    path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("blend"))
}

fn thumbnail(input: impl Read) -> Option<Vec<u8>> {
    // Limit both compressed input and decoded data, even for an enormous project.
    let mut input = BufReader::new(input.take(LIMIT));
    let mut magic = [0; 4];
    input.read_exact(&mut magic).ok()?;
    let stream = magic.as_slice().chain(input);
    if magic.starts_with(&[0x1f, 0x8b]) {
        extract(flate2::read::GzDecoder::new(stream))
    } else if magic == [0x28, 0xb5, 0x2f, 0xfd] {
        extract(ruzstd::decoding::StreamingDecoder::new_with_max_window_size(stream, LIMIT).ok()?)
    } else {
        extract(stream)
    }
}

fn extract(input: impl Read) -> Option<Vec<u8>> {
    let mut input = input.take(LIMIT);
    let mut header = [0; 12];
    input.read_exact(&mut header).ok()?;
    // Legacy 32/64-bit and large-block (Blender 5) little-endian files.
    let block_size = match &header[..9] {
        b"BLENDER_v" => 20,
        b"BLENDER-v" => 24,
        b"BLENDER17" if &header[9..] == b"-01" => {
            let mut version = [0; 5];
            input.read_exact(&mut version).ok()?;
            if version[0] != b'v' {
                return None;
            }
            32
        }
        _ => return None,
    };
    let mut block = [0; 32];
    let length = loop {
        input.read_exact(&mut block[..block_size]).ok()?;
        let len = if block_size == 32 {
            u64::from_le_bytes(block[16..24].try_into().ok()?)
        } else {
            u32::from_le_bytes(block[4..8].try_into().ok()?) as u64
        };
        match &block[..4] {
            b"TEST" => break len,
            b"REND" if len <= input.limit() => {
                std::io::copy(&mut input.by_ref().take(len), &mut std::io::sink()).ok()?;
            }
            _ => return None,
        }
    };

    let mut shape = [0; 8];
    input.read_exact(&mut shape).ok()?;
    let width = u32::from_le_bytes(shape[..4].try_into().ok()?);
    let height = u32::from_le_bytes(shape[4..].try_into().ok()?);
    if !(1..=1024).contains(&width) || !(1..=1024).contains(&height) || length != u64::from(8 + width * height * 4) {
        return None;
    }
    // The bottom row is stored first.
    let mut pixels = vec![0; (width * height * 4) as usize];
    for row in pixels.chunks_exact_mut(width as usize * 4).rev() {
        input.read_exact(row).ok()?;
    }
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(&mut png, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.write_header().ok()?.write_image_data(&pixels).ok()?;
    Some(png)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn sample(header: &[u8], size: usize) -> Vec<u8> {
        let mut bytes = header.to_vec();
        for (code, body) in [
            (b"REND", &[0; 72][..]),
            (b"TEST", &[1, 0, 0, 0, 2, 0, 0, 0, 1, 2, 3, 255, 4, 5, 6, 255][..]),
        ] {
            let mut block = vec![0; size];
            block[..4].copy_from_slice(code);
            block[if size == 32 { 16 } else { 4 }] = body.len() as u8;
            bytes.extend(block);
            bytes.extend(body);
        }
        bytes
    }

    #[test]
    fn reads_saved_pixels_top_first_across_formats() {
        for (header, size) in [
            (b"BLENDER_v280".as_slice(), 20),
            (b"BLENDER-v403", 24),
            (b"BLENDER17-01v0500", 32),
        ] {
            let bytes = sample(header, size);
            let image = thumbnail(bytes.as_slice()).unwrap();
            let mut decoder = png::Decoder::new(std::io::Cursor::new(&image)).read_info().unwrap();
            let mut rgba = [0; 8];
            decoder.next_frame(&mut rgba).unwrap();
            assert_eq!(rgba, [4, 5, 6, 255, 1, 2, 3, 255]);
            let mut gzip = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
            gzip.write_all(&bytes).unwrap();
            let zstd = ruzstd::encoding::compress_to_vec(bytes.as_slice(), ruzstd::encoding::CompressionLevel::Fastest);
            assert_eq!(thumbnail(gzip.finish().unwrap().as_slice()), Some(image.clone()));
            assert_eq!(thumbnail(zstd.as_slice()), Some(image));
        }
    }

    #[test]
    fn skips_missing_truncated_and_invalid_thumbnails() {
        let mut bytes = sample(b"BLENDER-v400", 24);
        for n in 0..bytes.len() {
            assert!(thumbnail(&bytes[..n]).is_none());
        }
        let offset = bytes.len() - 16;
        bytes[offset..offset + 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(thumbnail(bytes.as_slice()).is_none());
        bytes[offset] = 2;
        bytes[offset + 1..offset + 4].fill(0);
        assert!(thumbnail(bytes.as_slice()).is_none());
        bytes[12..16].copy_from_slice(b"GLOB");
        assert!(thumbnail(bytes.as_slice()).is_none());
    }
}
