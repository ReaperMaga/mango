//! System playback only. Each window owns at most one stream. Polling both drains PCM
//! and renews the lease, so a crashed webview cannot keep recording.
use base64::Engine;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

const CAPACITY: usize = 16000 * 2 * 15;
struct Capture {
    bytes: Vec<u8>,
    last_read: Instant,
    error: Option<String>,
    closed: bool,
}
impl Capture {
    fn active(&mut self) -> bool {
        if self.last_read.elapsed() >= Duration::from_secs(15) {
            self.fail("Desktop recording timed out. Start it again.");
        }
        !self.closed && self.error.is_none()
    }
    fn fail(&mut self, message: &str) {
        self.bytes.clear();
        self.error.get_or_insert_with(|| message.to_string());
    }
    fn append(&mut self, data: &[u8]) {
        if !self.active() {
            return;
        }
        if self.bytes.len() + data.len() > CAPACITY {
            self.fail("Desktop recording fell behind. Start it again.");
        } else {
            self.bytes.extend_from_slice(data);
        }
    }
    fn read(&mut self, stop: bool) -> Result<String, String> {
        self.active();
        self.closed |= stop;
        if let Some(error) = &self.error {
            return Err(error.clone());
        }
        self.last_read = Instant::now();
        // Keep a trailing half-sample for the next read.
        let n = self.bytes.len() & !1;
        let result = base64::engine::general_purpose::STANDARD.encode(&self.bytes[..n]);
        self.bytes.drain(..n);
        Ok(result)
    }
}
type Stream = Arc<Mutex<Capture>>;
type Streams = HashMap<String, (String, Stream)>;
static STREAMS: LazyLock<Mutex<Streams>> = LazyLock::new(Default::default);

pub fn close(label: &str) {
    if let Some((_, stream)) = STREAMS.lock().unwrap().remove(label) {
        stream.lock().unwrap().closed = true;
    }
}

#[tauri::command]
pub async fn desktop_audio_start(window: tauri::Window) -> Result<String, String> {
    let label = window.label().to_owned();
    let id = uuid::Uuid::new_v4().to_string();
    let stream = Arc::new(Mutex::new(Capture {
        bytes: vec![],
        last_read: Instant::now(),
        error: None,
        closed: false,
    }));
    {
        let mut streams = STREAMS.lock().unwrap();
        if let Some((_, current)) = streams.get(&label) {
            if current.lock().unwrap().active() {
                return Err("Desktop audio is already recording.".into());
            }
        }
        streams.insert(label, (id.clone(), stream.clone()));
    }
    std::thread::spawn(move || {
        if let Err(e) = record(&stream) {
            stream.lock().unwrap().fail(&e);
        }
    });
    Ok(id)
}

#[tauri::command]
pub async fn desktop_audio_read(
    window: tauri::Window,
    id: String,
    stop: bool,
) -> Result<String, String> {
    let mut streams = STREAMS.lock().unwrap();
    let (_, stream) = streams
        .get(window.label())
        .filter(|(token, _)| *token == id)
        .ok_or("Desktop recording has ended.")?;
    let result = stream.lock().unwrap().read(stop);
    if stop || result.is_err() {
        streams.remove(window.label());
    }
    result
}

#[cfg(target_os = "linux")]
fn record(stream: &Stream) -> Result<(), String> {
    use std::process::Command;
    // PulseAudio's default sink monitor also works with PipeWire's Pulse server.
    let cmd = if let Some(exe) = crate::bin::find("parec") {
        let mut cmd = Command::new(exe);
        cmd.args([
            "--device=@DEFAULT_MONITOR@",
            "--raw",
            "--format=s16le",
            "--rate=16000",
            "--channels=1",
            "--latency-msec=100",
        ]);
        cmd
    } else {
        let mut cmd = Command::new(
            crate::bin::find("gst-launch-1.0")
                .ok_or("Install pulseaudio-utils (parec) for desktop sound.")?,
        );
        cmd.args([
            "-q",
            "pulsesrc",
            "device=@DEFAULT_MONITOR@",
            "!",
            "audioconvert",
            "!",
            "audioresample",
            "!",
            "audio/x-raw,format=S16LE,channels=1,rate=16000",
            "!",
            "fdsink",
            "fd=1",
        ]);
        cmd
    };
    read_pipe(stream, cmd)
}

#[cfg(target_os = "linux")]
fn read_pipe(stream: &Stream, mut cmd: std::process::Command) -> Result<(), String> {
    use std::{io::Read, process::Stdio};
    crate::bin::hide_console(&mut cmd);
    if !stream.lock().unwrap().active() {
        return Ok(());
    }
    let mut child = cmd
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut pipe = child.stdout.take().unwrap();
    let output = stream.clone();
    let reader = std::thread::spawn(move || {
        let mut buf = [0; 8192];
        while let Ok(n) = pipe.read(&mut buf) {
            if n == 0 {
                break;
            }
            output.lock().unwrap().append(&buf[..n]);
        }
    });
    while !reader.is_finished() && stream.lock().unwrap().active() {
        std::thread::sleep(Duration::from_millis(40));
    }
    let _ = child.kill();
    let _ = child.wait();
    let _ = reader.join();
    if stream.lock().unwrap().active() {
        Err(
            "Cannot record desktop sound. Check PulseAudio or PipeWire and the default output."
                .into(),
        )
    } else {
        Ok(())
    }
}

#[cfg(windows)]
fn record(stream: &Stream) -> Result<(), String> {
    use windows::Win32::{Media::Audio::*, System::Com::*};
    // All COM objects and borrowed packet buffers stay on this worker thread.
    unsafe fn capture(stream: &Stream) -> windows::core::Result<()> {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let device = devices.GetDefaultAudioEndpoint(eRender, eConsole)?;
        let client: IAudioClient = device.Activate(CLSCTX_ALL, None)?;
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_PCM as u16,
            nChannels: 1,
            nSamplesPerSec: 16000,
            nAvgBytesPerSec: 32000,
            nBlockAlign: 2,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK
                | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM
                | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY,
            1_000_000,
            0,
            &format,
            None,
        )?;
        let input: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        while stream.lock().unwrap().active() {
            if input.GetNextPacketSize()? == 0 {
                std::thread::sleep(Duration::from_millis(10));
                continue;
            }
            let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
            input.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
            let len = frames as usize * 2;
            if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 {
                stream.lock().unwrap().append(&vec![0; len]);
            } else if !data.is_null() && len > 0 {
                stream
                    .lock()
                    .unwrap()
                    .append(std::slice::from_raw_parts(data, len));
            }
            input.ReleaseBuffer(frames)?;
        }
        client.Stop()
    }
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(|e| e.to_string())?;
        let result = capture(stream);
        CoUninitialize();
        result.map_err(|e| format!("Check Windows audio output and recording permissions. {e}"))
    }
}

#[cfg(target_os = "macos")]
fn record(stream: &Stream) -> Result<(), String> {
    use std::ffi::c_void;
    extern "C" {
        fn mango_playback_start() -> *mut c_void;
        fn mango_playback_read(ptr: *mut c_void, samples: *mut f32, count: usize) -> i32;
        fn mango_playback_stop(ptr: *mut c_void);
    }
    // A single retained session is owned by this thread. Callbacks never hold a Rust pointer.
    let session = unsafe { mango_playback_start() };
    if session.is_null() {
        return Err("Desktop sound requires macOS 13 or later.".into());
    }
    let mut samples = vec![0f32; 32000];
    let mut result = Ok(());
    while stream.lock().unwrap().active() {
        let n = unsafe { mango_playback_read(session, samples.as_mut_ptr(), samples.len()) };
        if n < 0 {
            result = Err("Allow Mango in System Settings → Privacy & Security → Screen & System Audio Recording and try again.".into());
            break;
        }
        let bytes: Vec<_> = samples[..n as usize]
            .iter()
            .flat_map(|x| ((x * 32767.) as i16).to_le_bytes())
            .collect();
        stream.lock().unwrap().append(&bytes);
        std::thread::sleep(Duration::from_millis(40));
    }
    unsafe { mango_playback_stop(session) };
    result
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
fn record(_: &Stream) -> Result<(), String> {
    Err("Desktop audio is unavailable on this system.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "linux")]
    #[test]
    fn reload_stops_a_silent_recorder_and_discards_the_stream() {
        let session = Arc::new(Mutex::new(Capture {
            bytes: vec![],
            last_read: Instant::now(),
            error: None,
            closed: false,
        }));
        let label = "test-audio-window";
        STREAMS
            .lock()
            .unwrap()
            .insert(label.into(), ("fake".into(), session.clone()));
        let mut cmd = std::process::Command::new("/bin/sh");
        crate::bin::hide_console(&mut cmd);
        // Three synthetic samples, then an open but idle output pipe. No sound device.
        cmd.args(["-c", r"printf '\000\000\001\000\377\377'; exec sleep 5"]);
        let input = session.clone();
        let recorder = std::thread::spawn(move || read_pipe(&input, cmd));
        let deadline = Instant::now() + Duration::from_secs(3);
        while session.lock().unwrap().bytes.len() < 6 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        let samples = session.lock().unwrap().read(false).unwrap();
        close(label);
        recorder.join().unwrap().unwrap();
        assert!(Instant::now() < deadline);
        assert_eq!(samples, "AAABAP//");
        assert!(!session.lock().unwrap().active());
        assert!(!STREAMS.lock().unwrap().contains_key(label));
    }

    #[test]
    fn reads_complete_samples_once_and_expires() {
        let mut s = Capture {
            bytes: vec![],
            last_read: Instant::now(),
            error: None,
            closed: false,
        };
        s.append(&[1, 2, 3]);
        assert_eq!(s.read(false).unwrap(), "AQI=");
        s.append(&[4]);
        assert_eq!(s.read(false).unwrap(), "AwQ=");
        assert_eq!(s.read(false).unwrap(), "");
        s.append(&[5, 6]);
        s.last_read -= Duration::from_secs(20);
        assert!(s.read(false).is_err());
        assert!(s.bytes.is_empty());
    }
}
