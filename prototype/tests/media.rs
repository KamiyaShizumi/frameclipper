// SPDX-License-Identifier: GPL-3.0-or-later

use frame_clipper_prototype::{Cancellation, PreviewQuality, StreamKind, Tools};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

struct Fixture {
    directory: PathBuf,
    media: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let app_root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let test_root = app_root.join(".agent-work/prototype-tests");
        fs::create_dir_all(&test_root).unwrap();
        let ticks = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = test_root.join(format!("{}-{ticks}", std::process::id()));
        fs::create_dir(&directory).unwrap();
        let media = directory.join("视频 帧测试.mp4");
        Self { directory, media }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.media);
        let _ = fs::remove_dir(&self.directory);
    }
}

fn invoke(path: &Path, commands: &[&str], working: &Path, input_at_end: Option<&Path>) -> String {
    let mut command = Command::new(path);
    command
        .args(commands)
        .current_dir(working)
        .env("TMP", working)
        .env("TEMP", working);
    if let Some(path) = input_at_end {
        command.arg(path);
    }
    let output = command.output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap()
}

fn frame_hashes(output: &str) -> Vec<&str> {
    output
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(|line| line.rsplit(',').next().unwrap().trim())
        .collect()
}

#[test]
#[ignore = "requires the pinned FFmpeg and FFprobe build"]
fn native_raw_preserves_10_bit_samples_and_odd_chroma_dimensions() {
    let tool_dir = PathBuf::from(std::env::var_os("FC_TEST_MEDIA_BIN").unwrap());
    let ffmpeg = tool_dir.join(format!("ffmpeg{}", std::env::consts::EXE_SUFFIX));
    let fixture = Fixture::new();
    let first: Vec<u8> = (0u16..3267)
        .flat_map(|sample| (sample % 1024).to_le_bytes())
        .collect();
    let second: Vec<u8> = (0u32..3267)
        .flat_map(|sample| (((sample * 57 + 31) % 1024) as u16).to_le_bytes())
        .collect();
    let mut child = Command::new(&ffmpeg)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-f",
            "rawvideo",
            "-pixel_format",
            "yuv420p10le",
            "-video_size",
            "65x33",
            "-framerate",
            "4",
            "-i",
            "pipe:0",
            "-c:v",
            "ffv1",
            "-threads:v",
            "1",
            "-f",
            "matroska",
        ])
        .arg(&fixture.media)
        .current_dir(&fixture.directory)
        .env("TMP", &fixture.directory)
        .env("TEMP", &fixture.directory)
        .stdin(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    {
        let mut input = child.stdin.take().unwrap();
        input.write_all(&first).unwrap();
        input.write_all(&second).unwrap();
    }
    let encoded = child.wait_with_output().unwrap();
    assert!(
        encoded.status.success(),
        "{}",
        String::from_utf8_lossy(&encoded.stderr)
    );
    let original = fs::read(&fixture.media).unwrap();

    let cancellation = Cancellation::default();
    let tools = Tools::open(&tool_dir, &cancellation).unwrap();
    let source = tools.probe(&fixture.media, &cancellation).unwrap();
    let index = tools.index(&source, 0, &cancellation).unwrap();
    let raw = tools
        .native_raw_frame(&source, &index, 2, &cancellation)
        .unwrap();
    assert_eq!((raw.stream_index, raw.frame_number), (0, 2));
    assert_eq!(raw.bytes, second);
    assert_eq!(raw.layout.pixel_format, "yuv420p10le");
    assert_eq!((raw.layout.sample_bits, raw.layout.storage_bits), (10, 16));
    assert_eq!(raw.layout.byte_order, "little_endian");
    assert_eq!(raw.layout.byte_length, 6534);
    let actual = raw.layout.planes.map(|plane| {
        (
            plane.component,
            plane.offset,
            plane.width,
            plane.height,
            plane.row_bytes,
        )
    });
    assert_eq!(
        actual,
        [
            ("Y", 0, 65, 33, 130),
            ("U", 4290, 33, 17, 66),
            ("V", 5412, 33, 17, 66)
        ]
    );
    assert_eq!(fs::read(&fixture.media).unwrap(), original);
}

fn png_rgba_hash(ffmpeg: &Path, working: &Path, png: &[u8]) -> String {
    let mut child = Command::new(ffmpeg)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-f",
            "png_pipe",
            "-i",
            "pipe:0",
            "-c:v",
            "rawvideo",
            "-threads:v",
            "1",
            "-pix_fmt",
            "+rgba",
            "-f",
            "framehash",
            "-hash",
            "sha256",
            "pipe:1",
        ])
        .current_dir(working)
        .env("TMP", working)
        .env("TEMP", working)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(png).unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    let report = String::from_utf8(result.stdout).unwrap();
    let hashes = frame_hashes(&report);
    assert_eq!(hashes.len(), 1);
    hashes[0].into()
}

#[test]
#[ignore = "requires the pinned FFmpeg and FFprobe build"]
fn indexes_real_vfr_b_frames_and_checks_target_against_sequential_decode() {
    let tool_dir =
        PathBuf::from(std::env::var_os("FC_TEST_MEDIA_BIN").expect("set FC_TEST_MEDIA_BIN"));
    let cancellation = Cancellation::default();
    let tools = Tools::open(&tool_dir, &cancellation).unwrap();
    let capabilities = tools.capabilities(&cancellation).unwrap();
    assert!(capabilities.encoders_reported_by_tool.contains(&"ffv1"));
    assert!(capabilities.muxers_reported_by_tool.contains(&"mp4"));

    let fixture = Fixture::new();
    let ffmpeg = tool_dir.join(format!("ffmpeg{}", std::env::consts::EXE_SUFFIX));
    invoke(
        &ffmpeg,
        &[
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=1000:duration=3",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=160x96:rate=10:duration=1",
            "-map",
            "0:a",
            "-map",
            "1:v",
            "-vf",
            "select=not(eq(n\\,2)+eq(n\\,5)),setpts=PTS+2/TB",
            "-fps_mode:v",
            "passthrough",
            "-c:v",
            "libx264",
            "-bf",
            "2",
            "-x264-params",
            "b-adapt=0:keyint=20:min-keyint=20:scenecut=0",
            "-pix_fmt",
            "yuv420p",
            "-video_track_timescale",
            "1000",
            "-c:a",
            "aac",
            "-metadata:s:a:0",
            "language=eng",
        ],
        &fixture.directory,
        Some(&fixture.media),
    );

    let original = fs::read(&fixture.media).unwrap();
    let source = tools.probe(&fixture.media, &cancellation).unwrap();
    assert!(source.identity.file_id.is_some());
    assert_eq!(source.streams[0].kind, StreamKind::Audio);
    assert_eq!(source.streams[0].language.as_deref(), Some("eng"));
    assert_eq!(source.streams[1].kind, StreamKind::Video);
    assert_eq!(
        tools.index(&source, 0, &cancellation).unwrap_err().code,
        "video_stream_required"
    );

    let index = tools.index(&source, 1, &cancellation).unwrap();
    let ticks = index
        .frames()
        .iter()
        .map(|frame| frame.presentation_tick.unwrap())
        .collect::<Vec<_>>();
    assert_eq!(ticks, [2000, 2100, 2300, 2400, 2600, 2700, 2800, 2900]);
    assert!(
        index
            .frames()
            .iter()
            .any(|frame| frame.picture_type.as_deref() == Some("B"))
    );
    assert_eq!(index.frame_at_time("0.3", false).unwrap().number, 3);
    assert_eq!(index.range(3, 5).unwrap().count, 3);

    let path = fixture.media.to_str().unwrap();
    let sequential = invoke(
        &ffmpeg,
        &[
            "-nostdin",
            "-v",
            "error",
            "-noautorotate",
            "-i",
            path,
            "-map",
            "0:1",
            "-fps_mode",
            "passthrough",
            "-c:v",
            "rawvideo",
            "-threads:v",
            "1",
            "-pix_fmt",
            "+yuv420p",
            "-f",
            "framehash",
            "-hash",
            "sha256",
            "pipe:1",
        ],
        &fixture.directory,
        None,
    );
    let hashes = frame_hashes(&sequential);
    assert_eq!(hashes.len(), 8);
    let fourth = tools.frame_hash(&source, &index, 4, &cancellation).unwrap();
    assert_eq!(fourth.packed_bytes, 160 * 96 * 3 / 2);
    assert_eq!(fourth.sha256, hashes[3]);
    assert_ne!(fourth.sha256, hashes[2]);
    let native = tools
        .native_raw_frame(&source, &index, 4, &cancellation)
        .unwrap();
    assert_eq!(native.sha256, hashes[3]);
    assert_eq!(native.layout.byte_length, 160 * 96 * 3 / 2);
    let sequential_rgba = invoke(
        &ffmpeg,
        &[
            "-nostdin",
            "-v",
            "error",
            "-noautorotate",
            "-i",
            path,
            "-map",
            "0:1",
            "-fps_mode",
            "passthrough",
            "-c:v",
            "rawvideo",
            "-threads:v",
            "1",
            "-pix_fmt",
            "rgba",
            "-f",
            "framehash",
            "-hash",
            "sha256",
            "pipe:1",
        ],
        &fixture.directory,
        None,
    );
    let rgba_hashes = frame_hashes(&sequential_rgba);
    assert_eq!(rgba_hashes.len(), 8);
    let preview = tools
        .preview_png(&source, &index, 4, PreviewQuality::Original, &cancellation)
        .unwrap();
    assert_eq!(preview.frame_number, 4);
    assert_eq!(preview.stream_index, 1);
    assert_eq!((preview.width, preview.height), (160, 96));
    let actual = png_rgba_hash(&ffmpeg, &fixture.directory, &preview.bytes);
    assert_eq!(actual, rgba_hashes[3]);
    assert_ne!(actual, rgba_hashes[2]);
    assert_eq!(fs::read(&fixture.media).unwrap(), original);

    let cancelled = Cancellation::default();
    cancelled.cancel();
    assert_eq!(
        tools.index(&source, 1, &cancelled).unwrap_err().code,
        "cancelled"
    );
    assert_eq!(
        tools
            .preview_png(&source, &index, 4, PreviewQuality::Original, &cancelled)
            .unwrap_err()
            .code,
        "cancelled"
    );
    assert_eq!(
        tools
            .native_raw_frame(&source, &index, 4, &cancelled)
            .unwrap_err()
            .code,
        "cancelled"
    );
    let mut updated = original;
    let modified = fs::metadata(&fixture.media).unwrap().modified().unwrap();
    *updated.last_mut().unwrap() ^= 1;
    fs::write(&fixture.media, &updated).unwrap();
    fs::File::options()
        .write(true)
        .open(&fixture.media)
        .unwrap()
        .set_times(fs::FileTimes::new().set_modified(modified))
        .unwrap();
    assert_eq!(
        fs::metadata(&fixture.media).unwrap().modified().unwrap(),
        modified
    );
    assert_eq!(
        tools
            .preview_png(&source, &index, 4, PreviewQuality::Original, &cancellation)
            .unwrap_err()
            .code,
        "source_changed"
    );
    updated.push(0);
    fs::write(&fixture.media, updated).unwrap();
    assert_eq!(
        tools.index(&source, 1, &cancellation).unwrap_err().code,
        "source_changed"
    );
    assert_eq!(
        tools
            .native_raw_frame(&source, &index, 4, &cancellation)
            .unwrap_err()
            .code,
        "source_changed"
    );
    assert_eq!(
        tools
            .preview_png(&source, &index, 4, PreviewQuality::Original, &cancellation)
            .unwrap_err()
            .code,
        "source_changed"
    );
}

#[test]
#[ignore = "requires the pinned FFmpeg and FFprobe build"]
fn preview_fit_cli_returns_a_png_without_modifying_the_source() {
    let tool_dir =
        PathBuf::from(std::env::var_os("FC_TEST_MEDIA_BIN").expect("set FC_TEST_MEDIA_BIN"));
    let fixture = Fixture::new();
    let ffmpeg = tool_dir.join(format!("ffmpeg{}", std::env::consts::EXE_SUFFIX));
    invoke(
        &ffmpeg,
        &[
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=1440x810:rate=1:duration=1",
            "-frames:v",
            "1",
            "-c:v",
            "ffv1",
            "-threads:v",
            "1",
            "-f",
            "matroska",
        ],
        &fixture.directory,
        Some(&fixture.media),
    );
    let source_bytes = fs::read(&fixture.media).unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_frame-clipper-prototype"))
        .arg("preview-png")
        .arg(&tool_dir)
        .arg(&fixture.media)
        .args(["0", "t:0", "fit"])
        .current_dir(&fixture.directory)
        .output()
        .unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    assert!(result.stderr.is_empty());
    assert!(result.stdout.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert_eq!(&result.stdout[16..20], &1280_u32.to_be_bytes());
    assert_eq!(&result.stdout[20..24], &720_u32.to_be_bytes());
    let _ = png_rgba_hash(&ffmpeg, &fixture.directory, &result.stdout);
    assert_eq!(fs::read(&fixture.media).unwrap(), source_bytes);
    assert_eq!(fs::read_dir(&fixture.directory).unwrap().count(), 1);
}
