//! A file's contents, put together from Lore's fragments. A hash names a piece of up to 256 KiB, packed or not, or a list of
//! pieces, which may be lists again. What the server says of sizes and places is checked before anything is made from it.

use std::collections::{HashMap, HashSet, VecDeque};
use std::future::Future;

use bytes::Bytes;

use super::client::Fail;
use super::Sig;

/// `FRAGMENT_SIZE_THRESHOLD`: no piece is larger, packed or unpacked.
const PIECE: usize = 256 << 10;
/// Lore's own limit for lists in lists.
const MAX_DEPTH: u8 = 8;
/// How many pieces are fetched, and held, at once: 2 MiB.
const WINDOW: usize = 8;
/// An entry of a list: a hash, and where its content begins in the whole.
const ENTRY: usize = 40;

mod flag {
    pub const LIST: u32 = 1;
    pub const LZ4: u32 = 1 << 1;
    pub const ZSTD: u32 = 1 << 3;
    pub const PACKED: u32 = 0b1111_1110;
    pub const ERASED: u32 = 0b11 << 8;
}

/// A piece as the server sends it.
#[derive(Clone)]
pub struct Piece {
    pub flags: u32,
    pub size: u64,
    pub payload: Bytes,
}

#[derive(Debug)]
pub enum Trouble {
    /// Erased on purpose (`lore file obliterate`), or lost: Lore answers both the same.
    Erased,
    /// Packed with Oodle, which isn't free to use.
    Oodle,
    /// Not as it should be.
    Broken(&'static str),
    Lore(Fail),
}

impl From<Fail> for Trouble {
    fn from(f: Fail) -> Self {
        Self::Lore(f)
    }
}

/// Where pieces come from. What it has no piece for, it leaves out.
pub trait Source: Send + Sync {
    fn get(&self, wanted: Vec<Sig>) -> impl Future<Output = Result<HashMap<Sig, Piece>, Fail>> + Send;
}

#[derive(Debug, PartialEq, Clone)]
enum Unpacked {
    Data(Bytes),
    List(Vec<(Sig, u64)>),
}

fn unpack(piece: Piece) -> Result<Unpacked, Trouble> {
    let Piece { flags, size, payload } = piece;
    if flags & flag::ERASED != 0 {
        return Err(Trouble::Erased);
    }
    if payload.is_empty() || payload.len() > PIECE || payload.len() as u64 > size {
        return Err(Trouble::Broken("a piece's size is wrong"));
    }
    let packed = flags & flag::PACKED;
    if flags & flag::LIST != 0 {
        if packed != 0 || payload.len() % ENTRY != 0 {
            return Err(Trouble::Broken("a list of pieces can't be read"));
        }
        let entries = payload.as_chunks::<ENTRY>().0.iter().map(|e| {
            let (hash, at) = e.split_at(32);
            (hash.try_into().expect("32 bytes"), u64::from_le_bytes(at.try_into().expect("8 bytes")))
        });
        return Ok(Unpacked::List(entries.collect()));
    }
    if size > PIECE as u64 {
        return Err(Trouble::Broken("a piece is too large"));
    }
    if packed == 0 {
        return if payload.len() as u64 == size { Ok(Unpacked::Data(payload)) } else { Err(Trouble::Broken("a piece is cut short")) };
    }
    let mut out = vec![0; size as usize];
    let done = if packed & flag::LZ4 != 0 {
        lz4_flex::block::decompress_into(&payload, &mut out).ok()
    } else if packed & flag::ZSTD != 0 {
        let mut decoder = ruzstd::decoding::FrameDecoder::new();
        decoder.set_max_window_size(8 << 20);
        decoder.decode_all(&payload, &mut out).ok()
    } else {
        return Err(Trouble::Oodle);
    };
    if done == Some(out.len()) {
        Ok(Unpacked::Data(out.into()))
    } else {
        Err(Trouble::Broken("a piece can't be unpacked"))
    }
}

enum Part {
    Loaded(Bytes),
    Piece { hash: Sig, start: u64, end: u64, depth: u8 },
}

/// Reads one content from the front, a few pieces ahead.
pub struct Reader<S> {
    source: S,
    parts: VecDeque<Part>,
    window: usize,
    /// Of all of it.
    pub size: u64,
}

impl<S: Source> Reader<S> {
    pub async fn open(source: S, hash: Sig) -> Result<Self, Trouble> {
        // The first pieces are often all that is wanted.
        let mut this = Self { source, parts: VecDeque::new(), window: 1, size: 0 };
        // Nothing has no piece.
        if hash != [0; 32] {
            let piece = this.source.get(vec![hash]).await?.remove(&hash).ok_or(Trouble::Erased)?;
            this.size = piece.size;
            this.parts.extend(parts(unpack(piece)?, 0, this.size, 0)?);
        }
        Ok(this)
    }

    /// The next bytes, none at the end. After an error there is no going on.
    pub async fn next(&mut self) -> Result<Option<Bytes>, Trouble> {
        self.peek().await?;
        Ok(match self.parts.pop_front() {
            Some(Part::Loaded(bytes)) => Some(bytes),
            _ => None,
        })
    }

    /// What [`Self::next`] will answer.
    pub async fn peek(&mut self) -> Result<Option<&Bytes>, Trouble> {
        while matches!(self.parts.front(), Some(Part::Piece { .. })) {
            self.load().await?;
        }
        Ok(match self.parts.front() {
            Some(Part::Loaded(bytes)) => Some(bytes),
            _ => None,
        })
    }

    /// All of it. The caller has looked at [`Self::size`].
    pub async fn all(mut self) -> Result<Vec<u8>, Trouble> {
        let mut out = Vec::new();
        while let Some(bytes) = self.next().await? {
            out.extend_from_slice(&bytes);
        }
        Ok(out)
    }

    /// Fetch the pieces at the front, as many as there is room for.
    async fn load(&mut self) -> Result<(), Trouble> {
        let (mut wanted, mut upto) = (HashSet::new(), 0);
        for part in self.parts.iter().take(self.window) {
            upto += 1;
            if let Part::Piece { hash, .. } = part {
                wanted.insert(*hash);
            }
        }
        self.window = (self.window * 2).min(WINDOW);
        let pieces = self.source.get(wanted.into_iter().collect()).await?;
        let unpacked = tokio::task::spawn_blocking(move || {
            pieces.into_iter().map(|(hash, piece)| Ok((hash, (piece.size, unpack(piece)?)))).collect::<Result<HashMap<_, _>, Trouble>>()
        });
        let unpacked = unpacked.await.map_err(|_| Trouble::Broken("unpacking stopped"))??;
        let front: Vec<Part> = self.parts.drain(..upto).collect();
        for part in front.into_iter().rev() {
            match part {
                Part::Loaded(_) => self.parts.push_front(part),
                Part::Piece { hash, start, end, depth } => {
                    let (size, content) = unpacked.get(&hash).ok_or(Trouble::Erased)?;
                    if *size != end - start {
                        return Err(Trouble::Broken("a piece has another size than its list says"));
                    }
                    for part in parts(content.clone(), start, end, depth)?.into_iter().rev() {
                        self.parts.push_front(part);
                    }
                }
            }
        }
        Ok(())
    }
}

/// What a piece from `start` to `end` of the whole is made of.
fn parts(content: Unpacked, start: u64, end: u64, depth: u8) -> Result<Vec<Part>, Trouble> {
    let list = match content {
        Unpacked::Data(bytes) => return Ok(vec![Part::Loaded(bytes)]),
        Unpacked::List(list) => list,
    };
    if depth >= MAX_DEPTH {
        return Err(Trouble::Broken("lists of pieces are nested too deep"));
    }
    if list.first().map(|e| e.1) != Some(start) {
        return Err(Trouble::Broken("a list of pieces begins elsewhere"));
    }
    let ends = list.iter().skip(1).map(|e| e.1).chain([end]);
    list.iter()
        .zip(ends)
        .map(|(&(hash, start), end)| {
            if start < end && hash != [0; 32] {
                Ok(Part::Piece { hash, start, end, depth: depth + 1 })
            } else {
                Err(Trouble::Broken("a list of pieces is out of order"))
            }
        })
        .collect()
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    /// Pieces by hash. The hashes are only names here.
    #[derive(Clone, Default)]
    pub struct Store {
        pub pieces: HashMap<Sig, Piece>,
        most: Arc<AtomicUsize>,
    }

    impl Source for Store {
        async fn get(&self, wanted: Vec<Sig>) -> Result<HashMap<Sig, Piece>, Fail> {
            self.most.fetch_max(wanted.len(), Ordering::Relaxed);
            Ok(wanted.into_iter().filter_map(|h| Some((h, self.pieces.get(&h)?.clone()))).collect())
        }
    }

    impl Store {
        pub fn add(&mut self, flags: u32, size: u64, payload: impl Into<Bytes>) -> Sig {
            let mut hash = [7; 32];
            hash[..8].copy_from_slice(&(self.pieces.len() as u64 + 1).to_le_bytes());
            self.pieces.insert(hash, Piece { flags, size, payload: payload.into() });
            hash
        }
        pub fn list(&mut self, size: u64, entries: &[(Sig, u64)]) -> Sig {
            let payload: Vec<u8> = entries.iter().flat_map(|(h, at)| h.iter().copied().chain(at.to_le_bytes())).collect();
            self.add(flag::LIST, size, payload)
        }
        async fn read(&self, hash: Sig) -> Result<Vec<u8>, Trouble> {
            Reader::open(self.clone(), hash).await?.all().await
        }
    }

    fn zstd(of: &str) -> Vec<u8> {
        ruzstd::encoding::compress_to_vec(of.as_bytes(), ruzstd::encoding::CompressionLevel::Fastest)
    }

    #[tokio::test]
    async fn pieces_become_the_whole_again() {
        let mut s = Store::default();
        let hello = "hello world".repeat(10);
        assert_eq!(s.read([0; 32]).await.unwrap(), b"");
        let plain = s.add(1 << 18, 110, hello.clone());
        let zstd = s.add(flag::ZSTD, 110, zstd(&hello));
        let lz4 = s.add(flag::LZ4, 110, lz4_flex::block::compress(hello.as_bytes()));
        for h in [plain, zstd, lz4] {
            assert_eq!(s.read(h).await.unwrap(), hello.as_bytes());
        }
        // Lists in a list, and the same piece many times.
        let inner: Vec<(Sig, u64)> = (0..20).map(|n| ([plain, zstd, lz4][n % 3], 330 + n as u64 * 110)).collect();
        let inner = s.list(2200, &inner);
        let all = s.list(2640, &[(plain, 0), (zstd, 110), (lz4, 220), (inner, 330), (plain, 2530)]);
        assert_eq!(s.read(all).await.unwrap(), hello.repeat(24).as_bytes());

        // Many different ones: never more at once than there is room for.
        let many: Vec<(Sig, u64)> = (0..50u64).map(|n| (s.add(0, 100, vec![n as u8; 100]), n * 100)).collect();
        let many = s.list(5000, &many);
        assert_eq!(s.read(many).await.unwrap(), (0..5000).map(|n| (n / 100) as u8).collect::<Vec<u8>>());
        assert_eq!(s.most.load(Ordering::Relaxed), WINDOW);
    }

    #[tokio::test]
    async fn nonsense_is_refused() {
        let mut s = Store::default();
        let ok = s.add(0, 3, "abc");
        let huge = u64::MAX;
        let packed = zstd(&"hello world".repeat(10));
        let cases = [
            s.add(0, 4, "abc"),
            s.add(0, 2, "abc"),
            s.add(0, 0, ""),
            s.add(0, huge, "abc"),
            s.add(flag::LZ4, huge, "abc"),
            s.add(flag::LZ4, 200_000, "abc"),
            s.add(flag::ZSTD, 109, packed.clone()),
            s.add(flag::ZSTD, 111, packed.clone()),
            s.add(flag::ZSTD, 110, packed[..20].to_vec()),
            s.add(flag::LIST | flag::ZSTD, 110, packed.clone()),
            s.add(flag::LIST, 50, vec![1; 41]),
            s.list(43, &[(ok, 1)]),
            s.list(43, &[(ok, 0)]),
            s.list(huge, &[(ok, 0), (ok, 3)]),
            s.list(83, &[(ok, 0), (ok, 0)]),
            s.list(83, &[(ok, 0), (ok, huge)]),
            s.list(43, &[([0; 32], 0)]),
        ];
        for (n, hash) in cases.into_iter().enumerate() {
            assert!(matches!(s.read(hash).await, Err(Trouble::Broken(_))), "case {n}");
        }
        // A list that names itself.
        let own = s.add(flag::LIST, 41, "");
        let payload: Vec<u8> = own.iter().copied().chain([0; 8]).collect();
        s.pieces.get_mut(&own).unwrap().payload = payload.into();
        assert!(matches!(s.read(own).await, Err(Trouble::Broken("lists of pieces are nested too deep"))));

        let oodle = s.add(1 << 2, 100, "abc");
        assert!(matches!(s.read(oodle).await, Err(Trouble::Oodle)));
        let erased = s.add(1 << 8, 100, "");
        assert!(matches!(s.read(erased).await, Err(Trouble::Erased)));
        let hole = s.list(103, &[(ok, 0), ([9; 32], 3)]);
        assert!(matches!(s.read(hole).await, Err(Trouble::Erased)));
    }
}
