// SPDX-License-Identifier: GPL-3.0-or-later

use crate::index::{MAX_INDEX_FRAMES, scan_frames};
use crate::preview::{MAX_INPUT_PIXELS, dimensions, read_png};
use crate::process::{PROBE_TIMEOUT, RunLimit, TrackedOutput, capture, fingerprint, run};
use crate::raw::MAX_RAW_PIXELS;
use crate::source::{FingerprintScope, guard_source_read, local_path, runtime_temp};
use crate::{
    CONTRACT_VERSION, Cancellation, CommandRecord, Failure, Frame, FrameIndex, NativeRawFrame,
    PreviewPng, PreviewQuality, RawLayout, Result, SourceIdentity, TimeBase,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

const VERSION: &str = "9.1-essentials_build-www.gyan.dev";
const FFMPEG_SHA256: &str = "ed8f66cb877087a96f5bbb40a2944f0e764f2ad8870d5cb647360d912e62bc07";
const FFPROBE_SHA256: &str = "df0199f606faa88e9ad192732a7c3987acfb647663534c297772e17730611a08";
// Containers used for the prototype. Script/playlist demuxers are excluded.
const DEMUXERS: &str = "asf,avi,dv,flv,matroska,mov,mpeg,mpegts,mpegvideo,mxf,nut,ogg,rm";
const FRAME_FIELDS: &str = concat!(
    "frame=stream_index,pts,pkt_dts,best_effort_timestamp,duration,key_frame,pict_type,width,height,pix_fmt",
    ":frame_side_data_list=:frame_side_data=:frame_side_data_components=:frame_side_data_component=",
    ":frame_side_data_pieces=:frame_side_data_piece="
);
const INDEX_TIMEOUT: Duration = Duration::from_secs(30 * 60);
type IndexProgress<'a> = &'a mut (dyn FnMut(usize, Option<u8>) + Send);

pub(crate) struct ScanSlice {
    pub start_us: Option<i64>,
    pub end_us: Option<i64>,
    pub limit: usize,
    pub retain: usize,
    pub timeout: Option<Duration>,
}

#[derive(Clone, Copy)]
pub(crate) enum PreviewPosition {
    Ordinal,
    Timestamp {
        start_us: Option<i64>,
        time_base: TimeBase,
        pts: i64,
    },
}

impl PreviewPosition {
    pub(crate) fn earlier_seek(self) -> Option<Self> {
        let Self::Timestamp {
            start_us: Some(start_us),
            time_base,
            pts,
        } = self
        else {
            return None;
        };
        Some(Self::Timestamp {
            start_us: Some(start_us.saturating_sub(3_000_000)).filter(|&start| start > 0),
            time_base,
            pts,
        })
    }
}

pub(crate) fn display_micros(micros: i64) -> String {
    let magnitude = micros.unsigned_abs();
    let sign = if micros < 0 { "-" } else { "" };
    format!(
        "{sign}{}.{:06}",
        magnitude / 1_000_000,
        magnitude % 1_000_000
    )
}

fn index_args(
    source: &MediaSource,
    stream_index: u32,
    threads: usize,
    interval: Option<&str>,
) -> Vec<OsString> {
    let mut arguments = decoder_args(threads);
    arguments.extend(args(&["-select_streams"]));
    arguments.push(stream_index.to_string().into());
    if let Some(interval) = interval {
        arguments.extend(args(&["-read_intervals", interval]));
    }
    arguments.extend(args(&[
        "-show_frames",
        "-show_entries",
        FRAME_FIELDS,
        "-of",
        "compact=p=1:nk=0:e=none",
        "-i",
    ]));
    arguments.push(source.identity.path.as_os_str().to_owned());
    arguments
}

fn index_threads(stream: &Stream, desktop: bool) -> usize {
    if desktop
        && stream.details["width"]
            .as_u64()
            .is_some_and(|width| width >= 3000)
    {
        std::thread::available_parallelism().map_or(1, |cores| (cores.get() / 2).clamp(1, 4))
    } else {
        1
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamKind {
    Video,
    Audio,
    Subtitle,
    AttachedPicture,
    Attachment,
    Data,
    Unknown,
}

#[derive(Debug, Serialize)]
pub struct Stream {
    pub index: u32,
    pub kind: StreamKind,
    pub codec: Option<String>,
    pub time_base: Option<TimeBase>,
    pub language: Option<String>,
    pub title: Option<String>,
    pub details: Value,
}

#[derive(Debug, Serialize)]
pub struct MediaSource {
    pub contract_version: u32,
    pub identity: SourceIdentity,
    pub tool_version: String,
    pub status: &'static str,
    pub format: Value,
    pub streams: Vec<Stream>,
    pub chapters: Vec<Value>,
}

#[derive(Debug, Serialize)]
pub struct Capabilities {
    pub version: String,
    pub encoders_reported_by_tool: Vec<&'static str>,
    pub muxers_reported_by_tool: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
pub struct FrameHash {
    pub stream_index: u32,
    pub frame_number: usize,
    pub pixel_format: String,
    pub packed_bytes: u64,
    pub sha256: String,
}

#[derive(Deserialize)]
struct Probe {
    format: Value,
    #[serde(default)]
    streams: Vec<Value>,
    #[serde(default)]
    chapters: Vec<Value>,
}

#[derive(Clone)]
pub struct Tools {
    ffmpeg: PathBuf,
    ffprobe: PathBuf,
    temp: PathBuf,
}

pub(crate) fn args(values: &[&str]) -> Vec<OsString> {
    values.iter().map(|value| OsString::from(*value)).collect()
}

fn input_args() -> Vec<OsString> {
    decoder_args(1)
}

pub(crate) fn decoder_args(threads: usize) -> Vec<OsString> {
    let mut arguments = args(&[
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        DEMUXERS,
        "-threads",
    ]);
    arguments.push(threads.to_string().into());
    arguments
}

impl Tools {
    pub fn open(directory: &Path, cancellation: &Cancellation) -> Result<Self> {
        let directory = local_path(directory)?;
        let temp = runtime_temp()?;
        let ffmpeg = locate(&directory, &temp, "ffmpeg", FFMPEG_SHA256, cancellation)?;
        let ffprobe = locate(&directory, &temp, "ffprobe", FFPROBE_SHA256, cancellation)?;
        Ok(Self {
            ffmpeg,
            ffprobe,
            temp,
        })
    }

    pub fn capabilities(&self, cancellation: &Cancellation) -> Result<Capabilities> {
        let mut commands = Vec::new();
        let encoders = self
            .execute_text(
                &self.ffmpeg,
                &args(&["-hide_banner", "-encoders"]),
                cancellation,
                &mut commands,
            )
            .map_err(|error| error.with_commands(std::mem::take(&mut commands)))?;
        let muxers = self
            .execute_text(
                &self.ffmpeg,
                &args(&["-hide_banner", "-muxers"]),
                cancellation,
                &mut commands,
            )
            .map_err(|error| error.with_commands(commands))?;
        Ok(Capabilities {
            version: VERSION.into(),
            encoders_reported_by_tool: listed(
                &encoders,
                &[
                    "png", "bmp", "tiff", "libjxl", "libwebp", "ppm", "pam", "exr", "rawvideo",
                    "ffv1", "libx264",
                ],
            ),
            muxers_reported_by_tool: listed(
                &muxers,
                &["image2", "rawvideo", "matroska", "mp4", "mov", "webm"],
            ),
        })
    }

    pub fn probe(&self, path: &Path, cancellation: &Cancellation) -> Result<MediaSource> {
        self.probe_with_scope(path, cancellation, FingerprintScope::Full)
    }

    pub(crate) fn probe_with_scope(
        &self,
        path: &Path,
        cancellation: &Cancellation,
        scope: FingerprintScope,
    ) -> Result<MediaSource> {
        let path = local_path(path)?;
        let guard = guard_source_read(&path);
        let identity = SourceIdentity::read(&path, cancellation, scope)?;
        let mut commands = Vec::new();
        let mut arguments = input_args();
        arguments.extend(args(&[
            "-show_format",
            "-show_streams",
            "-show_chapters",
            "-of",
            "json",
            "-i",
        ]));
        arguments.push(identity.path.as_os_str().to_owned());
        let result = (|| {
            let text = self.execute_text(&self.ffprobe, &arguments, cancellation, &mut commands)?;
            check_diagnostics(&commands)?;
            let probe: Probe = serde_json::from_str(&text)
                .map_err(|error| Failure::new("probe_invalid", error.to_string()))?;
            let streams = probe
                .streams
                .into_iter()
                .map(describe_stream)
                .collect::<Result<Vec<_>>>()?;
            let status = if streams
                .iter()
                .any(|stream| stream.kind == StreamKind::Video)
            {
                "probed"
            } else {
                "no_timed_video"
            };
            identity.finish_read(guard, cancellation)?;
            Ok(MediaSource {
                contract_version: CONTRACT_VERSION,
                identity,
                tool_version: VERSION.into(),
                status,
                format: probe.format,
                streams,
                chapters: probe.chapters,
            })
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub fn index(
        &self,
        source: &MediaSource,
        stream_index: u32,
        cancellation: &Cancellation,
    ) -> Result<FrameIndex> {
        self.index_with_progress(source, stream_index, cancellation, None)
    }

    pub(crate) fn index_with_progress(
        &self,
        source: &MediaSource,
        stream_index: u32,
        cancellation: &Cancellation,
        mut progress: Option<IndexProgress<'_>>,
    ) -> Result<FrameIndex> {
        let mut frames = Vec::new();
        let mut last_sent = None::<Instant>;
        let complete = self.scan_index(
            source,
            stream_index,
            cancellation,
            progress.is_some(),
            |frame, percent| {
                if let Some(report) = progress.as_mut()
                    && last_sent.is_none_or(|time| time.elapsed() >= Duration::from_millis(250))
                {
                    report(frame.number, percent);
                    last_sent = Some(Instant::now());
                }
                frames.push(frame);
            },
        )?;
        Self::finish_index(source, stream_index, frames, complete)
    }

    pub(crate) fn video_stream(source: &MediaSource, index: u32) -> Result<&Stream> {
        source
            .streams
            .iter()
            .find(|stream| stream.index == index && stream.kind == StreamKind::Video)
            .ok_or_else(|| Failure::new("video_stream_required", "Select a timed video stream."))
    }

    pub(crate) fn index_tool_signature(
        stream: &Stream,
    ) -> (&'static str, &'static str, &'static str, usize) {
        (
            VERSION,
            FFMPEG_SHA256,
            FFPROBE_SHA256,
            index_threads(stream, true),
        )
    }

    pub(crate) fn finish_index(
        source: &MediaSource,
        stream_index: u32,
        frames: Vec<Frame>,
        complete: bool,
    ) -> Result<FrameIndex> {
        let mut index = FrameIndex::new(
            source.identity.sha256.clone(),
            VERSION.into(),
            stream_index,
            Self::video_stream(source, stream_index)?.time_base,
            frames,
        );
        index.complete = complete;
        Ok(index)
    }

    pub(crate) fn scan_index(
        &self,
        source: &MediaSource,
        stream_index: u32,
        cancellation: &Cancellation,
        desktop: bool,
        mut receive: impl FnMut(Frame, Option<u8>) + Send,
    ) -> Result<bool> {
        let stream = Self::video_stream(source, stream_index)?;
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancellation)?;
        let arguments = index_args(source, stream_index, index_threads(stream, desktop), None);
        let mut commands = Vec::new();
        let capped = AtomicBool::new(false);
        let report_limit = desktop.then_some(&capped);
        let limit = report_limit.map_or(RunLimit::Deadline(INDEX_TIMEOUT), RunLimit::Output);
        let seconds = |value: &Value| {
            value
                .as_str()
                .and_then(|text| text.parse::<f64>().ok())
                .filter(|value| value.is_finite() && *value > 0.0)
        };
        let stream_duration =
            seconds(&stream.details["duration"]).or_else(|| seconds(&source.format["duration"]));
        let result = (|| {
            run(
                &self.ffprobe,
                &self.temp,
                &arguments,
                cancellation,
                limit,
                |output| {
                    let mut origin = None;
                    let mut max_percent = None;
                    scan_frames(
                        output,
                        stream_index,
                        MAX_INDEX_FRAMES,
                        report_limit,
                        |frame| {
                            if origin.is_none() {
                                origin = frame.presentation_tick;
                            }
                            let percent = (|| {
                                let ticks =
                                    i128::from(frame.presentation_tick?) - i128::from(origin?);
                                let base = stream.time_base?;
                                let seconds = ticks as f64 * f64::from(base.numerator)
                                    / f64::from(base.denominator);
                                Some((100.0 * seconds / stream_duration?).clamp(0.0, 99.0) as u8)
                            })();
                            max_percent = max_percent.max(percent);
                            receive(frame, max_percent);
                        },
                    )
                },
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            source.identity.finish_read(guard, cancellation)?;
            Ok(!capped.load(Ordering::Acquire))
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub(crate) fn scan_slice(
        &self,
        source: &MediaSource,
        stream_index: u32,
        cancellation: &Cancellation,
        slice: &ScanSlice,
        mut progress: impl FnMut(usize) + Send,
    ) -> Result<(Vec<Frame>, bool)> {
        let stream = Self::video_stream(source, stream_index)?;
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancellation)?;
        let interval = if slice.start_us.is_none() && slice.end_us.is_none() {
            None
        } else {
            Some(format!(
                "{}%{}",
                slice.start_us.map(display_micros).unwrap_or_default(),
                slice.end_us.map(display_micros).unwrap_or_default()
            ))
        };
        let arguments = index_args(
            source,
            stream_index,
            index_threads(stream, true),
            interval.as_deref(),
        );
        let capped = AtomicBool::new(false);
        let limit = slice.timeout.map_or(RunLimit::Output(&capped), |timeout| {
            RunLimit::BoundedOutput(&capped, timeout)
        });
        let mut commands = Vec::new();
        let result = (|| {
            let frames = run(
                &self.ffprobe,
                &self.temp,
                &arguments,
                cancellation,
                limit,
                |output| {
                    let mut frames = VecDeque::new();
                    let mut last = None::<Instant>;
                    let mut input_format = None;
                    let mut format_changed = false;
                    scan_frames(output, stream_index, slice.limit, Some(&capped), |frame| {
                        if last.is_none_or(|time| time.elapsed() >= Duration::from_millis(250)) {
                            progress(frame.number);
                            last = Some(Instant::now());
                        }
                        if slice.start_us.is_none() {
                            let format = (frame.width, frame.height, frame.pixel_format.clone());
                            format_changed |=
                                input_format.get_or_insert_with(|| format.clone()) != &format;
                        }
                        if frames.len() == slice.retain {
                            frames.pop_front();
                        }
                        frames.push_back(frame);
                    })?;
                    if format_changed && slice.retain < slice.limit {
                        return Err(Failure::new(
                            "frame_format_changed",
                            "The decoded format changed before the requested frame.",
                        ));
                    }
                    Ok(Vec::from(frames))
                },
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            source.identity.finish_read(guard, cancellation)?;
            Ok((
                frames,
                slice.end_us.is_none() && !capped.load(Ordering::Acquire),
            ))
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub fn frame_hash(
        &self,
        source: &MediaSource,
        index: &FrameIndex,
        number: usize,
        cancellation: &Cancellation,
    ) -> Result<FrameHash> {
        let frame = indexed_frame(source, index, number)?;
        let pixel_format = frame
            .pixel_format
            .as_ref()
            .filter(|value| {
                !value.is_empty()
                    && value
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_')
            })
            .ok_or_else(|| {
                Failure::new(
                    "pixel_format_unknown",
                    "The selected frame has no known pixel format.",
                )
            })?;
        source.identity.recheck(cancellation)?;
        let mut arguments =
            native_frame_args(source, index.stream_index, number, pixel_format, None);
        arguments.extend(args(&["-f", "framehash", "-hash", "sha256", "pipe:1"]));
        let mut commands = Vec::new();
        let result = (|| {
            let report =
                self.execute_text(&self.ffmpeg, &arguments, cancellation, &mut commands)?;
            check_diagnostics(&commands)?;
            let (packed_bytes, sha256) = parse_hash(&report)?;
            source.identity.recheck(cancellation)?;
            Ok(FrameHash {
                stream_index: index.stream_index,
                frame_number: number,
                pixel_format: pixel_format.to_string(),
                packed_bytes,
                sha256,
            })
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub fn native_raw_frame(
        &self,
        source: &MediaSource,
        index: &FrameIndex,
        number: usize,
        cancellation: &Cancellation,
    ) -> Result<NativeRawFrame> {
        cancellation.check()?;
        let frame = indexed_frame(source, index, number)?;
        let layout = RawLayout::for_frame(frame)?;
        // The framehash and rawvideo muxers consume separately decoded packets.
        let reference = self.frame_hash(source, index, number, cancellation)?;
        let mut arguments = native_frame_args(
            source,
            index.stream_index,
            number,
            layout.pixel_format,
            Some(MAX_RAW_PIXELS),
        );
        arguments.extend(args(&["-f", "rawvideo", "pipe:1"]));
        let mut commands = Vec::new();
        let result = (|| {
            let bytes = run(
                &self.ffmpeg,
                &self.temp,
                &arguments,
                cancellation,
                RunLimit::Deadline(PROBE_TIMEOUT),
                |reader| {
                    let mut bytes = Vec::with_capacity(layout.byte_length + 1);
                    reader
                        .take(layout.byte_length as u64 + 1)
                        .read_to_end(&mut bytes)?;
                    Ok(bytes)
                },
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            let actual = fingerprint(&mut bytes.as_slice(), Some(cancellation))?;
            if bytes.len() != layout.byte_length
                || actual.bytes != reference.packed_bytes
                || actual.sha256 != reference.sha256
            {
                return Err(Failure::new(
                    "raw_verification_failed",
                    "The decoded RAW data differs from its layout or the reference frame.",
                ));
            }
            source.identity.recheck(cancellation)?;
            Ok(NativeRawFrame {
                stream_index: index.stream_index,
                frame_number: number,
                layout,
                sha256: actual.sha256,
                bytes,
            })
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub fn preview_png(
        &self,
        source: &MediaSource,
        index: &FrameIndex,
        number: usize,
        quality: PreviewQuality,
        cancellation: &Cancellation,
    ) -> Result<PreviewPng> {
        let frame = indexed_frame(source, index, number)?;
        self.preview_indexed_frame(source, index.stream_index, frame, quality, cancellation)
    }

    pub(crate) fn preview_indexed_frame(
        &self,
        source: &MediaSource,
        stream_index: u32,
        frame: &Frame,
        quality: PreviewQuality,
        cancellation: &Cancellation,
    ) -> Result<PreviewPng> {
        self.preview_at_position(
            source,
            stream_index,
            frame,
            quality,
            cancellation,
            PreviewPosition::Ordinal,
        )
    }

    pub(crate) fn preview_at_position(
        &self,
        source: &MediaSource,
        stream_index: u32,
        frame: &Frame,
        quality: PreviewQuality,
        cancellation: &Cancellation,
        position: PreviewPosition,
    ) -> Result<PreviewPng> {
        let number = frame.number;
        let (input, output) = dimensions(frame, quality)?;
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancellation)?;

        let (width, height) = output;
        let threads = match position {
            PreviewPosition::Ordinal => 1,
            PreviewPosition::Timestamp { .. } => {
                index_threads(Self::video_stream(source, stream_index)?, true)
            }
        };
        let mut arguments = frame_input_args(source, stream_index, Some(MAX_INPUT_PIXELS), threads);
        let mut filter = frame_filter(&mut arguments, position, number)?;
        if input != output {
            filter.push_str(&format!(",scale={width}:{height}"));
        }
        arguments.extend(args(&["-vf"]));
        arguments.push(filter.into());
        arguments.extend(args(&[
            "-frames:v",
            "1",
            "-fps_mode",
            "passthrough",
            "-noautoscale",
            "-c:v",
            "png",
            "-compression_level",
            "3",
            "-threads:v",
            "1",
            "-pix_fmt",
            "rgba",
            "-f",
            "image2pipe",
            "pipe:1",
        ]));
        let mut commands = Vec::new();
        let result = (|| {
            let bytes = run(
                &self.ffmpeg,
                &self.temp,
                &arguments,
                cancellation,
                RunLimit::Deadline(PROBE_TIMEOUT),
                |reader| read_png(reader, output),
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            source.identity.finish_read(guard, cancellation)?;
            Ok(PreviewPng {
                stream_index,
                frame_number: number,
                quality,
                width,
                height,
                bytes,
            })
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub(crate) fn still_output(
        &self,
        source: &MediaSource,
        stream: u32,
        target: &crate::still::Target,
        pixels: crate::still::StillPixels,
        muxer: &str,
        cancel: &Cancellation,
    ) -> Result<Vec<u8>> {
        let video = Self::video_stream(source, stream)?;
        let format = pixels.format;
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancel)?;
        let mut arguments = frame_input_args(
            source,
            stream,
            Some(MAX_RAW_PIXELS),
            index_threads(video, true),
        );
        let mut filter = frame_filter(&mut arguments, target.position, target.frame.number)?;
        let rgb = format.starts_with("rgb");
        if pixels.pq {
            filter.push_str(",scale=iw:ih:in_color_matrix=bt2020:in_range=tv:out_range=pc,format=rgb48be,setparams=range=full:color_primaries=bt2020:color_trc=smpte2084:colorspace=gbr");
        } else if rgb {
            filter.push_str(",scale=iw:ih,format=");
            filter.push_str(format);
        }
        arguments.extend(args(&[
            "-vf",
            &filter,
            "-frames:v",
            "1",
            "-fps_mode",
            "passthrough",
            "-threads:v",
            "1",
        ]));
        let (codec, muxer) = match muxer {
            "png" | "ppm" | "pam" => (muxer, "image2pipe"),
            "framehash" => ("rawvideo", "framehash"),
            _ => ("rawvideo", "rawvideo"),
        };
        arguments.extend(args(&["-c:v", codec, "-pix_fmt"]));
        arguments.push(format!("+{format}").into());
        arguments.extend(args(&["-f", muxer]));
        if muxer == "framehash" {
            arguments.extend(args(&["-hash", "sha256"]));
        }
        arguments.push("pipe:1".into());
        let mut commands = Vec::new();
        let result = (|| {
            let bytes = run(
                &self.ffmpeg,
                &self.temp,
                &arguments,
                cancel,
                RunLimit::Deadline(PROBE_TIMEOUT),
                |reader| {
                    let mut bytes = Vec::new();
                    reader.take(112 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
                    if bytes.is_empty() || bytes.len() > 112 * 1024 * 1024 {
                        return Err(Failure::new(
                            "still_output_invalid",
                            "The decoder output is empty or exceeds the byte limit.",
                        ));
                    }
                    Ok(bytes)
                },
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            source.identity.finish_read(guard, cancel)?;
            Ok(bytes)
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub(crate) fn verify_image_file(
        &self,
        path: &Path,
        image: &str,
        format: &str,
        cancel: &Cancellation,
    ) -> Result<(u64, String)> {
        let demuxer = format!("{image}_pipe");
        let mut arguments = args(&[
            "-v",
            "error",
            "-nostdin",
            "-xerror",
            "-protocol_whitelist",
            "file",
            "-f",
            &demuxer,
            "-threads",
            "1",
            "-i",
        ]);
        arguments.push(path.as_os_str().to_owned());
        if image != "png" && format == "rgb48be" {
            // The Netpbm decoders expose 16-bit RGB in native byte order.
            arguments.extend(args(&[
                "-filter_threads",
                "1",
                "-vf",
                "scale=iw:ih,format=rgb48be",
            ]));
        }
        arguments.extend(args(&[
            "-frames:v",
            "1",
            "-c:v",
            "rawvideo",
            "-threads:v",
            "1",
            "-pix_fmt",
        ]));
        arguments.push(format!("+{format}").into());
        arguments.extend(args(&["-f", "framehash", "-hash", "sha256", "pipe:1"]));
        let mut commands = Vec::new();
        let result = (|| {
            let text = self.execute_text(&self.ffmpeg, &arguments, cancel, &mut commands)?;
            check_diagnostics(&commands)?;
            parse_hash(&text)
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub(crate) fn still_metadata(
        &self,
        source: &MediaSource,
        stream: u32,
        frame: &Frame,
        base: TimeBase,
        cancel: &Cancellation,
    ) -> Result<Value> {
        let pts = frame.pts.ok_or_else(|| {
            Failure::new("still_metadata_unavailable", "The frame has no source PTS.")
        })?;
        let micros = i64::try_from(
            (i128::from(pts) * i128::from(base.numerator) * 1_000_000)
                .div_euclid(i128::from(base.denominator)),
        )
        .map_err(|_| {
            Failure::new(
                "still_metadata_unavailable",
                "The timestamp is outside the probe range.",
            )
        })?;
        let start = micros.saturating_sub(500_000);
        let end = micros.saturating_add(500_000);
        let interval = if start > 0 {
            format!("{}%{}", display_micros(start), display_micros(end))
        } else {
            format!("%{}", display_micros(end))
        };
        let mut arguments = input_args();
        arguments.extend(args(&["-select_streams", &stream.to_string(), "-read_intervals", &interval,
            "-show_frames", "-show_entries", concat!(
                "frame=pts,color_range,color_space,color_primaries,color_transfer,chroma_location,",
                "interlaced_frame,top_field_first,sample_aspect_ratio:",
                "frame_side_data=side_data_type,red_x,red_y,green_x,green_y,blue_x,blue_y,",
                "white_point_x,white_point_y,min_luminance,max_luminance,max_content,max_average,rotation:",
                "frame_side_data_components=:frame_side_data_component=:frame_side_data_pieces=:frame_side_data_piece="
            ), "-of", "json", "-i"]));
        arguments.push(source.identity.path.as_os_str().to_owned());
        let mut commands = Vec::new();
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancel)?;
        let text = self.execute_text(&self.ffprobe, &arguments, cancel, &mut commands)?;
        check_diagnostics(&commands)?;
        source.identity.finish_read(guard, cancel)?;
        let report: Value = serde_json::from_str(&text).map_err(std::io::Error::other)?;
        let mut matches = report["frames"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|item| item["pts"].as_i64() == Some(pts));
        let mut found = matches
            .next()
            .filter(|_| matches.next().is_none())
            .cloned()
            .ok_or_else(|| {
                Failure::new(
                    "still_metadata_unavailable",
                    "The metadata probe did not identify a unique frame.",
                )
            })?;
        if let Some(list) = found["side_data_list"].as_array_mut() {
            for item in list {
                if let Some(item) = item.as_object_mut() {
                    item.retain(|key, _| key != "components");
                }
            }
        }
        Ok(found)
    }

    pub(crate) fn still_rpu(
        &self,
        source: &MediaSource,
        stream: u32,
        frame: &Frame,
        metadata: &Value,
        base: TimeBase,
        cancel: &Cancellation,
    ) -> Result<(Option<Vec<u8>>, Value)> {
        let pts = frame
            .pts
            .filter(|pts| Some(*pts) == frame.presentation_tick && pts.unsigned_abs() <= (1 << 53))
            .ok_or_else(crate::dovi::unconfirmed)?;
        let micros = media_micros(pts, base).ok_or_else(crate::dovi::unconfirmed)?;
        let start = micros.saturating_sub(4_000_000).max(0);
        let end = micros.saturating_add(2_000_000);
        let interval = format!("{}%{}", display_micros(start), display_micros(end));
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancel)?;
        let mut probe = input_args();
        probe.extend(args(&[
            "-select_streams",
            &stream.to_string(),
            "-read_intervals",
            &interval,
            "-show_packets",
            "-show_entries",
            "packet=pts,dts,size",
            "-of",
            "json",
            "-i",
        ]));
        probe.push(source.identity.path.as_os_str().to_owned());
        let mut commands = Vec::new();
        let result = (|| {
            let text = self.execute_text(&self.ffprobe, &probe, cancel, &mut commands)?;
            check_diagnostics(&commands)?;
            let packets: Value = serde_json::from_str(&text).map_err(std::io::Error::other)?;
            let mut candidates = packets["packets"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|packet| packet["pts"].as_i64() == Some(pts));
            let packet = candidates
                .next()
                .filter(|_| candidates.next().is_none())
                .ok_or_else(crate::dovi::unconfirmed)?;
            let size = packet["size"]
                .as_str()
                .and_then(|value| value.parse::<usize>().ok())
                .ok_or_else(crate::dovi::unconfirmed)?;
            let mut config_probe = input_args();
            config_probe.extend(args(&[
                "-select_streams",
                &stream.to_string(),
                "-show_streams",
                "-show_data",
                "-show_entries",
                "stream=extradata,extradata_size",
                "-of",
                "json",
                "-i",
            ]));
            config_probe.push(source.identity.path.as_os_str().to_owned());
            let config: Value = serde_json::from_str(&self.execute_text(
                &self.ffprobe,
                &config_probe,
                cancel,
                &mut commands,
            )?)
            .map_err(std::io::Error::other)?;
            let length_size = crate::dovi::length_size(&config["streams"][0])?;

            let mut arguments = input_args();
            arguments.extend(args(&[
                "-nostdin",
                "-xerror",
                "-copyts",
                "-copytb",
                "1",
                "-seek_timestamp",
                "1",
                "-noaccurate_seek",
                "-ss",
                &display_micros(start),
                "-t",
                "8",
                "-i",
            ]));
            arguments.push(source.identity.path.as_os_str().to_owned());
            let filter = format!("noise=amount=0:drop=not(eq(pts\\,{pts}))");
            arguments.extend(args(&[
                "-map",
                &format!("0:{stream}"),
                "-c:v",
                "copy",
                "-bsf:v",
                &filter,
                "-f",
                "data",
                "pipe:1",
            ]));
            let bytes = run(
                &self.ffmpeg,
                &self.temp,
                &arguments,
                cancel,
                RunLimit::Deadline(PROBE_TIMEOUT),
                |reader| {
                    const MAX_ACCESS_UNIT: u64 = 24 * 1024 * 1024;
                    let mut bytes = Vec::new();
                    reader.take(MAX_ACCESS_UNIT + 1).read_to_end(&mut bytes)?;
                    if bytes.len() as u64 > MAX_ACCESS_UNIT {
                        return Err(crate::dovi::unconfirmed());
                    }
                    Ok(bytes)
                },
                &mut commands,
            )?;
            check_diagnostics(&commands)?;
            if bytes.len() != size {
                return Err(crate::dovi::unconfirmed());
            }
            let rpu = crate::dovi::from_access_unit(
                &bytes,
                length_size,
                crate::dovi::frame_reports_rpu(metadata),
            )?;
            source.identity.finish_read(guard, cancel)?;
            Ok((rpu, packet.clone()))
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    fn execute_text(
        &self,
        executable: &Path,
        arguments: &[OsString],
        cancellation: &Cancellation,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<String> {
        text_output(executable, &self.temp, arguments, cancellation, commands)
    }

    pub(crate) fn clip_command(
        &self,
        probe: bool,
        arguments: &[OsString],
        cancellation: &Cancellation,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<String> {
        let executable = if probe { &self.ffprobe } else { &self.ffmpeg };
        let text = self.execute_text(executable, arguments, cancellation, commands)?;
        check_diagnostics(commands)?;
        Ok(text)
    }

    pub(crate) fn clip_pixel_hash<T: Send>(
        &self,
        arguments: &[OsString],
        budget: Duration,
        cancellation: &Cancellation,
        read_hashes: impl FnOnce(&mut dyn Read) -> Result<T> + Send,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<T> {
        let last_write = Mutex::new(Instant::now());
        let limit = if budget == PROBE_TIMEOUT {
            RunLimit::Deadline(budget)
        } else {
            RunLimit::ActiveOutput {
                absolute: budget,
                last_write: &last_write,
            }
        };
        let output = run(
            &self.ffmpeg,
            &self.temp,
            arguments,
            cancellation,
            limit,
            |reader| {
                if budget == PROBE_TIMEOUT {
                    read_hashes(reader)
                } else {
                    read_hashes(&mut TrackedOutput {
                        reader,
                        last_write: &last_write,
                    })
                }
            },
            commands,
        )?;
        check_diagnostics(commands)?;
        Ok(output)
    }
}

fn indexed_frame<'a>(
    source: &MediaSource,
    index: &'a FrameIndex,
    number: usize,
) -> Result<&'a Frame> {
    if source.identity.sha256 != index.source_sha256 || index.tool_version != VERSION {
        return Err(Failure::new(
            "index_mismatch",
            "The frame index does not match the media or tool version.",
        ));
    }
    index.frame_for_decode(number)
}

fn native_frame_args(
    source: &MediaSource,
    stream_index: u32,
    number: usize,
    pixel_format: &str,
    max_pixels: Option<u64>,
) -> Vec<OsString> {
    let mut arguments = frame_input_args(source, stream_index, max_pixels, 1);
    arguments.extend(args(&["-vf"]));
    arguments.push(format!("select=eq(n\\,{})", number - 1).into());
    arguments.extend(args(&[
        "-frames:v",
        "1",
        "-fps_mode",
        "passthrough",
        "-noautoscale",
        "-c:v",
        "rawvideo",
        "-threads:v",
        "1",
        "-pix_fmt",
    ]));
    arguments.push(format!("+{pixel_format}").into());
    arguments
}

fn media_micros(pts: i64, base: TimeBase) -> Option<i64> {
    i64::try_from(
        (i128::from(pts) * i128::from(base.numerator) * 1_000_000)
            .div_euclid(i128::from(base.denominator)),
    )
    .ok()
}

pub(crate) fn indexed_seek(index: &FrameIndex, frame: &Frame) -> PreviewPosition {
    if frame.number > 120
        && let (Some(pts), Some(time_base)) = (frame.pts, index.time_base)
        && frame.presentation_tick == Some(pts)
        && index
            .frames()
            .iter()
            .filter(|entry| entry.pts == Some(pts))
            .count()
            == 1
        && let Some(micros) = media_micros(pts, time_base)
    {
        PreviewPosition::Timestamp {
            start_us: Some(micros.saturating_sub(4_000_000)).filter(|&time| time > 0),
            time_base,
            pts,
        }
    } else {
        PreviewPosition::Ordinal
    }
}

fn frame_filter(
    arguments: &mut Vec<OsString>,
    position: PreviewPosition,
    number: usize,
) -> Result<String> {
    let PreviewPosition::Timestamp {
        start_us,
        time_base,
        pts,
    } = position
    else {
        return Ok(format!("select=eq(n\\,{})", number - 1));
    };
    if pts.unsigned_abs() > (1 << 53) {
        return Err(Failure::new(
            "index_seek_unconfirmed",
            "The timestamp exceeds the filter precision.",
        ));
    }
    let input = arguments.iter().position(|item| item == "-i").unwrap();
    let mut seek = args(&["-copyts"]);
    if let Some(start) = start_us {
        seek.extend(args(&["-seek_timestamp", "1", "-noaccurate_seek", "-ss"]));
        seek.push(display_micros(start).into());
    }
    arguments.splice(input..input, seek);
    Ok(format!(
        "settb={}/{},select=eq(pts\\,{pts})",
        time_base.numerator, time_base.denominator
    ))
}

fn frame_input_args(
    source: &MediaSource,
    stream_index: u32,
    max_pixels: Option<u64>,
    threads: usize,
) -> Vec<OsString> {
    let mut arguments = decoder_args(threads);
    arguments.extend(args(&[
        "-nostdin",
        "-xerror",
        "-filter_threads",
        "1",
        "-noautorotate",
    ]));
    if let Some(max_pixels) = max_pixels {
        arguments.extend(args(&["-max_pixels"]));
        arguments.push(max_pixels.to_string().into());
    }
    arguments.extend(args(&["-i"]));
    arguments.push(source.identity.path.as_os_str().to_owned());
    arguments.extend(args(&["-map"]));
    arguments.push(format!("0:{stream_index}").into());
    arguments
}

fn locate(
    directory: &Path,
    temp: &Path,
    name: &str,
    expected_hash: &str,
    cancellation: &Cancellation,
) -> Result<PathBuf> {
    let executable =
        local_path(&directory.join(format!("{name}{}", std::env::consts::EXE_SUFFIX)))?;
    if executable.parent() != Some(directory) || !executable.is_file() {
        return Err(Failure::new(
            "invalid_tool_path",
            "The media executable redirects outside the selected tool directory.",
        ));
    }
    if fingerprint(&mut File::open(&executable)?, Some(cancellation))?.sha256 != expected_hash {
        return Err(Failure::new(
            "tool_checksum_mismatch",
            format!("{name} does not match the pinned development build."),
        ));
    }
    let mut commands = Vec::new();
    let version = text_output(
        &executable,
        temp,
        &args(&["-version"]),
        cancellation,
        &mut commands,
    )
    .map_err(|error| error.with_commands(commands))?;
    let mut words = version.split_whitespace();
    if words.next() != Some(name)
        || words.next() != Some("version")
        || words.next() != Some(VERSION)
    {
        return Err(Failure::new(
            "tool_version_mismatch",
            format!("{name} reported an unexpected build version."),
        ));
    }
    Ok(executable)
}

fn text_output(
    executable: &Path,
    temp: &Path,
    arguments: &[OsString],
    cancellation: &Cancellation,
    commands: &mut Vec<CommandRecord>,
) -> Result<String> {
    let bytes = run(
        executable,
        temp,
        arguments,
        cancellation,
        RunLimit::Deadline(PROBE_TIMEOUT),
        capture,
        commands,
    )?;
    String::from_utf8(bytes).map_err(|error| Failure::new("tool_output_invalid", error.to_string()))
}

fn check_diagnostics(commands: &[CommandRecord]) -> Result<()> {
    if commands
        .last()
        .is_some_and(|record| !record.stderr.trim().is_empty())
    {
        return Err(Failure::new(
            "media_decode_reported_error",
            "The media tool reported decoding errors.",
        ));
    }
    Ok(())
}

fn listed<'a>(output: &str, names: &[&'a str]) -> Vec<&'a str> {
    names
        .iter()
        .copied()
        .filter(|name| {
            output
                .lines()
                .filter_map(|line| line.split_whitespace().nth(1))
                .any(|aliases| aliases.split(',').any(|alias| alias == *name))
        })
        .collect()
}

fn describe_stream(details: Value) -> Result<Stream> {
    let index = details["index"]
        .as_u64()
        .and_then(|index| index.try_into().ok())
        .ok_or_else(|| {
            Failure::new(
                "stream_index_invalid",
                "The media tool did not return a valid stream index.",
            )
        })?;
    let kind = match details["codec_type"].as_str() {
        Some("video") if details["disposition"]["attached_pic"].as_u64() == Some(1) => {
            StreamKind::AttachedPicture
        }
        Some("video") => StreamKind::Video,
        Some("audio") => StreamKind::Audio,
        Some("subtitle") => StreamKind::Subtitle,
        Some("attachment") => StreamKind::Attachment,
        Some("data") => StreamKind::Data,
        _ => StreamKind::Unknown,
    };
    Ok(Stream {
        index,
        kind,
        codec: details["codec_name"].as_str().map(str::to_owned),
        time_base: details["time_base"].as_str().and_then(TimeBase::parse),
        language: details["tags"]["language"].as_str().map(str::to_owned),
        title: details["tags"]["title"].as_str().map(str::to_owned),
        details,
    })
}

pub(crate) fn parse_hash(report: &str) -> Result<(u64, String)> {
    let invalid = || {
        Failure::new(
            "frame_hash_invalid",
            "Expected exactly one decoded frame hash.",
        )
    };
    let mut records = report
        .lines()
        .filter(|line| !line.starts_with('#') && !line.trim().is_empty());
    let mut record = records
        .next()
        .ok_or_else(invalid)?
        .split(',')
        .map(str::trim);
    let bytes = record
        .nth(4)
        .and_then(|value| value.parse::<u64>().ok())
        .filter(|&bytes| bytes > 0)
        .ok_or_else(invalid)?;
    let hash = record
        .next()
        .filter(|value| value.len() == 64 && value.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or_else(invalid)?;
    if record.next().is_some() || records.next().is_some() {
        return Err(invalid());
    }
    Ok((bytes, hash.into()))
}
