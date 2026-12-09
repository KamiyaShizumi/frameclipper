// SPDX-License-Identifier: GPL-3.0-or-later

use crate::aac_clip::{AacClip, AudioCopy, VideoClock};
use crate::export_files::Stage;
use crate::media::{args, decoder_args, display_micros};
use crate::process::PROBE_TIMEOUT;
use crate::source::guard_source_read;
use crate::{Cancellation, CommandRecord, Failure, Frame, FrameIndex, MediaSource, Result, Tools};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const MAX_FRAMES: usize = 2048;
const MAX_SECONDS: i128 = 60;
const MIN_PARALLEL_FRAMES: usize = 120;
const MAX_PARALLEL_PIXELS: u64 = 1920 * 1080;
const UHD_PIXEL_RATE_ALLOWANCE: u64 = 32_000_000;
const MAX_UHD_VERIFY_SECONDS: u64 = 600;
const HASH_OUTPUT_BYTES: u64 = 4 * 1024 * 1024;
const PROGRESS_INTERVAL: Duration = Duration::from_millis(250);

pub(crate) enum ClipVerification {
    Packets,
    Reference,
    Frames(usize),
    Audio,
}

#[derive(Serialize)]
pub(crate) struct Range {
    pub(crate) first: usize,
    pub(crate) last: usize,
    pub(crate) count: usize,
    start_tick: String,
    exclusive_end_tick: String,
}

pub(crate) struct Selection {
    range: Range,
    ticks: Vec<i64>,
    end: i64,
    next: Option<i64>,
    timescale: u32,
    seek: String,
    parallel_decode: bool,
    video_verify_budget: Duration,
}

#[derive(Deserialize)]
struct Packet {
    pts: i64,
    dts: i64,
    duration: i64,
    pos: String,
    size: String,
    flags: String,
    data_hash: String,
}

#[derive(Deserialize)]
struct Sample {
    streams: Vec<Value>,
    packets: Vec<Packet>,
}

pub(crate) struct Clip {
    selection: Selection,
    packets: Vec<Packet>,
    stream_details: Value,
    audio: Option<AacClip>,
}

fn unsafe_boundary() -> Failure {
    Failure::new(
        "clip_boundary_unsafe",
        "Start on an IDR frame and end immediately before the next IDR, or at the end of the video.",
    )
}

fn verification_failed() -> Failure {
    Failure::new(
        "clip_verification_failed",
        "The staged clip did not match the approved video packets, timing, color, or decoded frames.",
    )
}

fn unsupported() -> Failure {
    Failure::new(
        "clip_profile_unsupported",
        "Stream copy currently requires a Dolby Vision Profile 8.1 HEVC MP4 video.",
    )
}

fn pts(frame: &Frame) -> Result<i64> {
    frame
        .pts
        .filter(|pts| frame.presentation_tick == Some(*pts))
        .ok_or_else(unsafe_boundary)
}

fn video_verify_budget(frames: &[Frame]) -> Duration {
    if !frames
        .iter()
        .all(|frame| (frame.width, frame.height) == (Some(3840), Some(2160)))
    {
        return PROBE_TIMEOUT;
    }
    // Hashing UHD pixels scales with the amount of decoded data.
    let seconds = (3840 * 2160 * frames.len() as u64).div_ceil(UHD_PIXEL_RATE_ALLOWANCE);
    Duration::from_secs(seconds.clamp(PROBE_TIMEOUT.as_secs(), MAX_UHD_VERIFY_SECONDS))
}

impl Selection {
    pub(crate) fn new(index: &FrameIndex, first: usize, last: usize) -> Result<Self> {
        let range = index.range(first, last)?;
        let next_frame = index.frames().get(last);
        if range.first.keyframe_candidate != Some(true)
            || next_frame.is_some_and(|frame| frame.keyframe_candidate != Some(true))
        {
            return Err(unsafe_boundary());
        }
        let timescale = index
            .time_base
            .filter(|base| base.numerator == 1 && base.denominator <= 1_000_000)
            .ok_or_else(unsupported)?
            .denominator;
        let start = pts(range.first)?;
        let end = pts(range.last)?
            .checked_add(
                range
                    .last
                    .duration_tick
                    .filter(|&n| n > 0)
                    .ok_or_else(unsafe_boundary)?,
            )
            .ok_or_else(unsafe_boundary)?;
        let next = next_frame.map(pts).transpose()?;
        if start < 0 || end <= start || next.is_some_and(|next| next != end) {
            return Err(unsafe_boundary());
        }
        if range.count > MAX_FRAMES || i128::from(end - start) > MAX_SECONDS * i128::from(timescale)
        {
            return Err(Failure::new(
                "clip_range_limit",
                "Choose at most 60 seconds and 2048 frames.",
            ));
        }
        let frames = &index.frames()[first - 1..last];
        let ticks = frames.iter().map(pts).collect::<Result<Vec<_>>>()?;
        if ticks.windows(2).any(|pair| pair[0] >= pair[1]) {
            return Err(unsafe_boundary());
        }
        let micros =
            (i128::from(start) * 1_000_000 + i128::from(timescale / 2)) / i128::from(timescale);
        let seek = display_micros(i64::try_from(micros).map_err(|_| unsafe_boundary())?);
        Ok(Self {
            range: Range {
                first,
                last,
                count: range.count,
                start_tick: start.to_string(),
                exclusive_end_tick: end.to_string(),
            },
            ticks,
            end,
            next,
            timescale,
            seek,
            parallel_decode: frames.len() >= MIN_PARALLEL_FRAMES
                && frames.iter().all(|frame| {
                    frame
                        .width
                        .zip(frame.height)
                        .is_some_and(|(width, height)| {
                            width > 0
                                && height > 0
                                && u64::from(width) * u64::from(height) <= MAX_PARALLEL_PIXELS
                        })
                }),
            video_verify_budget: video_verify_budget(frames),
        })
    }
}

pub(crate) fn check_video(source: &MediaSource, stream: u32) -> Result<()> {
    let video = Tools::video_stream(source, stream)?;
    let supported_container = source.format["format_name"]
        .as_str()
        .is_some_and(|names| names.split(',').any(|name| name == "mp4"))
        && source.format["tags"]["major_brand"]
            .as_str()
            .is_some_and(|brand| brand != "qt  ");
    let supported_profile = crate::hdr_png::dolby_config(&video.details).is_some_and(|record| {
        record["dv_profile"] == 8
            && record["dv_bl_signal_compatibility_id"] == 1
            && record["rpu_present_flag"] == 1
            && record["el_present_flag"] == 0
            && record["bl_present_flag"] == 1
    });
    if !supported_container
        || !supported_profile
        || !crate::hdr_png::pq_base_layer(&video.details)
        || !matches!(
            video.details["codec_tag_string"].as_str(),
            Some("hvc1" | "hev1")
        )
    {
        return Err(unsupported());
    }
    Ok(())
}

impl Clip {
    pub(crate) fn prepare(
        tools: &Tools,
        source: &MediaSource,
        stream: u32,
        audio: Option<u32>,
        selection: Selection,
        cancel: &Cancellation,
    ) -> Result<Self> {
        let guard = guard_source_read(&source.identity.path);
        source.identity.recheck(cancel)?;
        let mut commands = Vec::new();
        let result = (|| {
            let source_path = &source.identity.path;
            let seek = (selection.range.first != 1).then_some(selection.seek.as_str());
            let mut sample = probe(
                tools,
                source_path,
                Some(stream),
                seek,
                selection.range.count,
                cancel,
                &mut commands,
            )?;
            let next_packet = if selection.next.is_some() {
                sample.packets.pop()
            } else {
                None
            };
            if sample.packets.len() != selection.range.count
                || sample.packets[0].pts != selection.ticks[0]
                || next_packet.as_ref().map(|packet| packet.pts) != selection.next
                || sample
                    .packets
                    .windows(2)
                    .any(|pair| pair[0].dts >= pair[1].dts)
                || next_packet
                    .as_ref()
                    .is_some_and(|next| sample.packets.last().unwrap().dts >= next.dts)
            {
                return Err(unsafe_boundary());
            }
            let mut presented: Vec<_> = sample.packets.iter().collect();
            presented.sort_unstable_by_key(|packet| packet.pts);
            for (position, packet) in presented.into_iter().enumerate() {
                let following = selection
                    .ticks
                    .get(position + 1)
                    .copied()
                    .unwrap_or(selection.end);
                if packet.pts != selection.ticks[position]
                    || packet.pts.checked_add(packet.duration) != Some(following)
                    || packet.flags.contains(['D', 'C'])
                {
                    return Err(unsafe_boundary());
                }
            }
            let length = length_size(tools, source_path, stream, cancel, &mut commands)?;
            let mut file = File::open(source_path)?;
            check_idr(&mut file, &sample.packets[0], length)?;
            if let Some(packet) = &next_packet {
                check_idr(&mut file, packet, length)?;
            }
            let stream_details = only_stream(sample.streams)?;
            let audio = audio
                .map(|index| {
                    let track = source
                        .streams
                        .iter()
                        .find(|track| track.index == index)
                        .ok_or_else(crate::aac_clip::unsupported_codec)?;
                    AacClip::prepare(
                        tools,
                        source_path,
                        index,
                        &track.details,
                        VideoClock {
                            start: selection.ticks[0],
                            end: selection.end,
                            scale: selection.timescale,
                        },
                        cancel,
                        &mut commands,
                    )
                })
                .transpose()?;
            source.identity.finish_read(guard, cancel)?;
            Ok(Self {
                selection,
                packets: sample.packets,
                stream_details,
                audio,
            })
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }

    pub(crate) fn range(&self) -> &Range {
        &self.selection.range
    }

    pub(crate) fn audio_stream(&self) -> Option<u32> {
        self.audio.as_ref().map(AacClip::index)
    }

    pub(crate) fn audio_copy(&self) -> Option<&AudioCopy> {
        self.audio.as_ref().map(AacClip::info)
    }

    pub(crate) fn stage(
        &self,
        tools: &Tools,
        source: &MediaSource,
        stream: u32,
        stage: &Stage,
        cancel: &Arc<Cancellation>,
        report: impl Fn(ClipVerification) + Sync,
    ) -> Result<PathBuf> {
        let path = stage.clip_path();
        let mut commands = Vec::new();
        let result = (|| {
            let selected = &self.selection;
            let count = selected.range.count.to_string();
            let timescale = selected.timescale.to_string();
            let mut arguments = decoder_args(1);
            arguments.extend(args(&["-nostdin", "-xerror", "-n"]));
            add_seek(&mut arguments, selected, false);
            arguments.extend(args(&["-i"]));
            arguments.push(source.identity.path.as_os_str().to_owned());
            // A duration limit can admit packets from the next GOP in decode
            // order. Cap video at the already verified packet count.
            arguments.extend(args(&["-map", &format!("0:{stream}"), "-frames:v", &count]));
            if let Some(audio) = &self.audio {
                let ticks = i128::from(selected.end - selected.ticks[0]);
                let scale = i128::from(selected.timescale);
                let micros = i64::try_from((ticks * 1_000_000 + scale / 2) / scale)
                    .map_err(|_| verification_failed())?;
                arguments.extend(args(&[
                    "-map",
                    &format!("0:{}", audio.index()),
                    // Seeking a reordered video can also return earlier AAC.
                    "-copypriorss:a",
                    "0",
                    "-t",
                    &display_micros(micros),
                    "-movie_timescale",
                    &audio.rate().to_string(),
                ]));
            }
            arguments.extend(args(&[
                "-c",
                "copy",
                "-tag:v",
                self.stream_details["codec_tag_string"]
                    .as_str()
                    .ok_or_else(verification_failed)?,
                "-map_chapters",
                "-1",
                "-avoid_negative_ts",
                "disabled",
                "-use_editlist",
                "1",
                "-video_track_timescale",
                &timescale,
                "-strict",
                "unofficial",
            ]));
            if let Some(created) = self.stream_details["tags"]["creation_time"].as_str() {
                // The MP4 muxer takes its track-header timestamp from container metadata.
                arguments.extend(args(&["-metadata", &format!("creation_time={created}")]));
            }
            arguments.extend(args(&["-f", "mp4"]));
            arguments.push(path.as_os_str().to_owned());
            tools.clip_command(false, &arguments, cancel, &mut commands)?;
            report(ClipVerification::Packets);
            let output = probe(
                tools,
                &path,
                self.audio.as_ref().map(|_| 0),
                None,
                selected.range.count,
                cancel,
                &mut commands,
            )?;
            if only_stream(output.streams)? != self.stream_details
                || output.packets.len() != self.packets.len()
            {
                return Err(verification_failed());
            }
            let start = selected.ticks[0];
            if self
                .packets
                .iter()
                .zip(&output.packets)
                .any(|(reference, output)| {
                    reference.pts.checked_sub(start) != Some(output.pts)
                        || reference.dts.checked_sub(start) != Some(output.dts)
                        || reference.duration != output.duration
                        || reference.flags != output.flags
                        || reference.data_hash != output.data_hash
                })
            {
                return Err(verification_failed());
            }
            let comparison = PixelComparison {
                ticks: &selected.ticks,
                state: Mutex::new(ComparisonState::default()),
                report: &report,
            };
            let source_decode =
                |threads, cancel: &Cancellation, commands: &mut Vec<CommandRecord>| {
                    decoded(
                        tools,
                        (&source.identity.path, stream, true),
                        selected,
                        threads,
                        cancel,
                        commands,
                        &comparison,
                    )
                };
            let staged_decode =
                |threads, cancel: &Cancellation, commands: &mut Vec<CommandRecord>| {
                    decoded(
                        tools,
                        (&path, 0, false),
                        selected,
                        threads,
                        cancel,
                        commands,
                        &comparison,
                    )
                };
            let use_parallel = selected.parallel_decode
                && thread::available_parallelism().is_ok_and(|cores| cores.get() >= 4);
            if use_parallel {
                // Keep the original four decoder threads split across two jobs.
                report(ClipVerification::Frames(0));
                decode_parallel(
                    cancel,
                    &mut commands,
                    |token, records| source_decode(2, token, records),
                    |token, records| staged_decode(2, token, records),
                )?;
            } else {
                report(ClipVerification::Reference);
                source_decode(4, cancel, &mut commands)?;
                report(ClipVerification::Frames(0));
                staged_decode(4, cancel, &mut commands)?;
            }
            cancel.check()?;
            comparison.finish()?;
            report(ClipVerification::Frames(selected.range.count));
            if let Some(audio) = &self.audio {
                report(ClipVerification::Audio);
                verify_audio_inventory(tools, &path, cancel, &mut commands)?;
                audio.verify(tools, &source.identity.path, &path, cancel, &mut commands)?;
            }
            Ok(path)
        })();
        result.map_err(|error: Failure| error.with_commands(commands))
    }
}

fn verify_audio_inventory(
    tools: &Tools,
    path: &Path,
    cancel: &Cancellation,
    commands: &mut Vec<CommandRecord>,
) -> Result<()> {
    let mut arguments = decoder_args(1);
    arguments.extend(args(&[
        "-show_streams",
        "-show_entries",
        "stream=index,codec_type,codec_name",
        "-of",
        "json",
        "-i",
    ]));
    arguments.push(path.as_os_str().to_owned());
    let text = tools.clip_command(true, &arguments, cancel, commands)?;
    let report: Value = serde_json::from_str(&text).map_err(|_| verification_failed())?;
    let streams = report["streams"]
        .as_array()
        .ok_or_else(verification_failed)?;
    if streams.len() != 2
        || streams[0]["index"] != 0
        || streams[0]["codec_name"] != "hevc"
        || streams[1]["index"] != 1
        || streams[1]["codec_name"] != "aac"
    {
        return Err(verification_failed());
    }
    Ok(())
}

fn only_stream(mut streams: Vec<Value>) -> Result<Value> {
    if streams.len() != 1 {
        return Err(verification_failed());
    }
    Ok(streams.pop().unwrap())
}

fn add_seek(arguments: &mut Vec<std::ffi::OsString>, selection: &Selection, decoded: bool) {
    if selection.range.first != 1 {
        arguments.extend(args(&["-seek_timestamp", "1", "-ss", &selection.seek]));
        if decoded {
            arguments.extend(args(&["-noaccurate_seek"]));
        }
    }
}

fn probe(
    tools: &Tools,
    path: &Path,
    stream: Option<u32>,
    seek: Option<&str>,
    count: usize,
    cancel: &Cancellation,
    commands: &mut Vec<CommandRecord>,
) -> Result<Sample> {
    let mut arguments = decoder_args(1);
    if let Some(stream) = stream {
        arguments.extend(args(&["-select_streams", &stream.to_string()]));
    }
    let interval = format!("{}%+#{}", seek.unwrap_or(""), count + 1);
    arguments.extend(args(&[
        "-read_intervals", &interval, "-show_streams", "-show_packets", "-show_data_hash", "sha256",
        "-show_entries", concat!(
            "stream=codec_type,codec_name,codec_tag_string,time_base,width,height,pix_fmt,chroma_location,",
            "color_range,color_space,color_transfer,color_primaries,sample_aspect_ratio,extradata_hash:",
            "stream_side_data:packet=pts,dts,duration,pos,size,flags,data_hash"
        ), "-of", "json", "-i",
    ]));
    arguments.push(path.as_os_str().to_owned());
    let text = tools.clip_command(true, &arguments, cancel, commands)?;
    serde_json::from_str(&text).map_err(|_| verification_failed())
}

fn length_size(
    tools: &Tools,
    path: &Path,
    stream: u32,
    cancel: &Cancellation,
    commands: &mut Vec<CommandRecord>,
) -> Result<usize> {
    let mut arguments = decoder_args(1);
    arguments.extend(args(&[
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
    arguments.push(path.as_os_str().to_owned());
    let value: Value =
        serde_json::from_str(&tools.clip_command(true, &arguments, cancel, commands)?)
            .map_err(|_| unsafe_boundary())?;
    crate::dovi::length_size(&value["streams"][0]).map_err(|_| unsafe_boundary())
}

fn check_idr(file: &mut (impl Read + Seek), packet: &Packet, length: usize) -> Result<()> {
    let mut remaining = packet
        .size
        .parse::<usize>()
        .ok()
        .filter(|size| *size <= 24 * 1024 * 1024)
        .ok_or_else(unsafe_boundary)?;
    let start = packet.pos.parse::<u64>().map_err(|_| unsafe_boundary())?;
    if !packet.flags.starts_with('K') {
        return Err(unsafe_boundary());
    }
    file.seek(SeekFrom::Start(start))?;
    let mut nal_count = 0;
    while remaining >= length + 3 && nal_count < 256 {
        let mut prefix = [0; 4];
        file.read_exact(&mut prefix[4 - length..])?;
        let size = u32::from_be_bytes(prefix) as usize;
        remaining -= length;
        if !(3..=remaining).contains(&size) {
            break;
        }
        let mut nal = [0; 3];
        file.read_exact(&mut nal)?;
        let kind = (nal[0] >> 1) & 63;
        if kind < 32 {
            if matches!(kind, 19 | 20)
                && nal[0] & 0x81 == 0
                && nal[1] >> 3 == 0
                && nal[1] & 7 != 0
                && nal[2] & 0x80 != 0
            {
                return Ok(());
            }
            break;
        }
        file.seek(SeekFrom::Current((size - 3) as i64))?;
        remaining -= size;
        nal_count += 1;
    }
    Err(unsafe_boundary())
}

struct Decoded {
    pts: i64,
    bytes: u64,
    hash: String,
}

#[derive(Default)]
struct ComparisonState {
    source: Vec<Decoded>,
    output: Vec<Decoded>,
    matched: usize,
    last_report: Option<Instant>,
}

struct PixelComparison<'a> {
    ticks: &'a [i64],
    state: Mutex<ComparisonState>,
    report: &'a (dyn Fn(ClipVerification) + Sync),
}

impl PixelComparison<'_> {
    fn record(&self, reference: bool, frame: Decoded) {
        let mut state = self.state.lock().unwrap();
        if reference {
            state.source.push(frame);
        } else {
            state.output.push(frame);
        }
        let next = state.matched;
        if let (Some(&tick), Some(source), Some(output)) = (
            self.ticks.get(next),
            state.source.get(next),
            state.output.get(next),
        ) && source.pts == tick
            && output.pts == tick - self.ticks[0]
            && source.bytes == output.bytes
            && source.hash == output.hash
        {
            state.matched += 1;
            if state.matched < self.ticks.len()
                && state
                    .last_report
                    .is_none_or(|time| time.elapsed() >= PROGRESS_INTERVAL)
            {
                state.last_report = Some(Instant::now());
                (self.report)(ClipVerification::Frames(state.matched));
            }
        }
    }

    fn finish(&self) -> Result<()> {
        let state = self.state.lock().unwrap();
        let expected = self.ticks.len();
        if state.matched == expected
            && state.source.len() == expected
            && state.output.len() == expected
        {
            Ok(())
        } else {
            Err(verification_failed())
        }
    }
}

fn decode_parallel(
    cancel: &Arc<Cancellation>,
    commands: &mut Vec<CommandRecord>,
    reference: impl FnOnce(&Cancellation, &mut Vec<CommandRecord>) -> Result<()> + Send,
    copy: impl FnOnce(&Cancellation, &mut Vec<CommandRecord>) -> Result<()>,
) -> Result<()> {
    let token = Cancellation::child(cancel);
    let mut reference_commands = Vec::new();
    let mut copy_commands = Vec::new();
    let pair = thread::scope(|scope| {
        let reference = thread::Builder::new()
            .name("clip-reference".into())
            .spawn_scoped(scope, || {
                let result = reference(&token, &mut reference_commands);
                if result.is_err() {
                    token.cancel();
                }
                result
            })?;
        let copy = copy(&token, &mut copy_commands);
        if copy.is_err() {
            token.cancel();
        }
        let reference = reference
            .join()
            .unwrap_or_else(|_| Err(verification_failed()));
        Ok::<_, Failure>((reference, copy))
    });
    commands.extend(reference_commands);
    commands.extend(copy_commands);
    cancel.check()?;
    match pair? {
        (Ok(()), Ok(())) => Ok(()),
        (Err(reference), Err(copy)) if reference.code == "cancelled" => Err(copy),
        (Err(error), _) | (_, Err(error)) => Err(error),
    }
}

fn decoded(
    tools: &Tools,
    (path, stream, reference): (&Path, u32, bool),
    selection: &Selection,
    threads: usize,
    cancel: &Cancellation,
    commands: &mut Vec<CommandRecord>,
    comparison: &PixelComparison<'_>,
) -> Result<()> {
    let base = format!("1/{}", selection.timescale);
    let mut arguments = decoder_args(threads);
    arguments.extend(args(&[
        "-nostdin",
        "-xerror",
        "-err_detect",
        "explode",
        "-copyts",
        "-noautorotate",
    ]));
    if reference {
        add_seek(&mut arguments, selection, true);
    }
    arguments.extend(args(&["-i"]));
    arguments.push(path.as_os_str().to_owned());
    arguments.extend(args(&["-map", &format!("0:{stream}"), "-vf"]));
    let filter = if reference {
        format!(
            "settb={base},select=between(pts\\,{}\\,{})",
            selection.ticks[0],
            selection.ticks.last().unwrap()
        )
    } else {
        format!("settb={base}")
    };
    arguments.push(filter.into());
    let count = selection.ticks.len() + usize::from(!reference);
    arguments.extend(args(&[
        "-frames:v",
        &count.to_string(),
        "-fps_mode",
        "passthrough",
        "-enc_time_base",
        &base,
        "-noautoscale",
        "-pix_fmt",
        "+yuv420p10le",
        "-c:v",
        "rawvideo",
        "-threads:v",
        "1",
        "-f",
        "framehash",
        "-hash",
        "sha256",
        "-flush_packets",
        "1",
    ]));
    arguments.extend(args(&["pipe:1"]));
    tools.clip_pixel_hash(
        &arguments,
        selection.video_verify_budget,
        cancel,
        |reader| read_hashes(reader, |frame| comparison.record(reference, frame)),
        commands,
    )
}

fn read_hashes(reader: &mut dyn Read, mut record: impl FnMut(Decoded)) -> Result<()> {
    let mut reader = BufReader::new(reader.take(HASH_OUTPUT_BYTES + 1));
    let mut line = Vec::new();
    let mut total = 0u64;
    loop {
        line.clear();
        let read = reader.read_until(b'\n', &mut line)?;
        if read == 0 {
            return Ok(());
        }
        total += read as u64;
        if total > HASH_OUTPUT_BYTES {
            return Err(Failure::new(
                "tool_output_limit",
                "Frame hash output exceeded 4 MiB.",
            ));
        }
        let text = std::str::from_utf8(&line)
            .map_err(|error| Failure::new("tool_output_invalid", error.to_string()))?
            .trim_end_matches(['\r', '\n']);
        if text.is_empty() || text.starts_with('#') {
            continue;
        }
        let mut fields = text.split(',').map(str::trim);
        let [
            Some(_),
            Some(_),
            Some(pts),
            Some(_),
            Some(bytes),
            Some(hash),
            None,
        ] = std::array::from_fn(|_| fields.next())
        else {
            return Err(verification_failed());
        };
        if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err(verification_failed());
        }
        record(Decoded {
            pts: pts.parse().map_err(|_| verification_failed())?,
            bytes: bytes.parse().map_err(|_| verification_failed())?,
            hash: hash.to_owned(),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DurationSource, TimeBase, TimestampSource};
    use std::io::Cursor;

    #[test]
    fn comparison_counts_only_the_consecutive_matching_pairs() {
        let counts = Mutex::new(Vec::new());
        let report = |step| {
            if let ClipVerification::Frames(count) = step {
                counts.lock().unwrap().push(count);
            }
        };
        let comparison = PixelComparison {
            ticks: &[1000, 2000, 3000],
            state: Mutex::new(ComparisonState::default()),
            report: &report,
        };
        let frame = |pts, bytes| Decoded {
            pts,
            bytes,
            hash: "hash".into(),
        };
        comparison.record(true, frame(1000, 8));
        comparison.record(true, frame(2000, 8));
        assert!(counts.lock().unwrap().is_empty());
        comparison.record(false, frame(0, 8));
        comparison.record(false, frame(1000, 9));
        comparison.record(false, frame(2000, 8));
        comparison.record(true, frame(3000, 8));
        assert_eq!(*counts.lock().unwrap(), [1]);
        assert!(comparison.finish().is_err());
    }

    #[test]
    fn comparison_accepts_independent_decoders_and_detects_extra_frames() {
        let comparison = PixelComparison {
            ticks: &[120, 240, 360],
            state: Mutex::new(ComparisonState::default()),
            report: &|_| {},
        };
        let frame = |pts| Decoded {
            pts,
            bytes: 8,
            hash: "hash".into(),
        };
        thread::scope(|scope| {
            scope.spawn(|| {
                for pts in [120, 240, 360] {
                    comparison.record(true, frame(pts));
                }
            });
            for pts in [0, 120, 240] {
                comparison.record(false, frame(pts));
            }
        });
        assert!(comparison.finish().is_ok());
        comparison.record(false, frame(360));
        assert!(comparison.finish().is_err());
    }

    #[test]
    fn only_a_sufficiently_large_uhd_clip_gets_a_longer_pixel_budget() {
        let mut frame = Frame {
            number: 1,
            pts: Some(0),
            dts: Some(0),
            presentation_tick: Some(0),
            duration_tick: Some(1000),
            timestamp_source: TimestampSource::PresentationTimestamp,
            duration_source: DurationSource::DecodedFrame,
            keyframe_candidate: Some(true),
            picture_type: None,
            width: Some(3840),
            height: Some(2160),
            pixel_format: None,
        };
        assert_eq!(
            video_verify_budget(&vec![frame.clone(); 192]),
            PROBE_TIMEOUT
        );
        assert_eq!(
            video_verify_budget(&vec![frame.clone(); 576]),
            Duration::from_secs(150)
        );
        frame.width = Some(1920);
        frame.height = Some(1080);
        assert_eq!(video_verify_budget(&vec![frame; 576]), PROBE_TIMEOUT);
    }

    fn wait_for_cancel(token: &Cancellation, _: &mut Vec<CommandRecord>) -> Result<()> {
        let started = Instant::now();
        loop {
            token.check()?;
            assert!(started.elapsed() < Duration::from_secs(3));
            thread::sleep(Duration::from_millis(1));
        }
    }

    #[test]
    fn parallel_decode_stops_the_other_side_and_preserves_its_failure() {
        let user = Arc::new(Cancellation::default());
        let mut commands = Vec::new();
        let fail = |_: &Cancellation, _: &mut Vec<CommandRecord>| Err(verification_failed());
        for attempt in [
            decode_parallel(&user, &mut commands, wait_for_cancel, fail),
            decode_parallel(&user, &mut commands, fail, wait_for_cancel),
        ] {
            assert!(matches!(attempt, Err(error) if error.code == "clip_verification_failed"));
        }
        assert!(user.check().is_ok());
    }

    #[test]
    fn cancelling_the_export_stops_both_decoders() {
        let user = Arc::new(Cancellation::default());
        let mut commands = Vec::new();
        let result = decode_parallel(&user, &mut commands, wait_for_cancel, |token, _| {
            user.cancel();
            token.check()?;
            Ok(())
        });
        assert!(matches!(result, Err(error) if error.code == "cancelled"));
    }

    #[test]
    fn checks_the_coded_idr_not_just_the_container_key_flag() {
        let packet = Packet {
            pts: 0,
            dts: 0,
            duration: 1,
            pos: "0".into(),
            size: "7".into(),
            flags: "K__".into(),
            data_hash: String::new(),
        };
        let sample =
            |nal_type: u8, first_slice| Cursor::new([0, 0, 0, 3, nal_type << 1, 1, first_slice]);
        assert!(check_idr(&mut sample(19, 128), &packet, 4).is_ok());
        assert!(check_idr(&mut sample(20, 128), &packet, 4).is_ok());
        assert_eq!(
            check_idr(&mut sample(21, 128), &packet, 4)
                .unwrap_err()
                .code,
            "clip_boundary_unsafe"
        );
        assert_eq!(
            check_idr(&mut sample(19, 0), &packet, 4).unwrap_err().code,
            "clip_boundary_unsafe"
        );
    }

    #[test]
    fn accepts_only_inclusive_complete_groups_or_the_final_group() {
        let frames = (1..=8)
            .map(|number| Frame {
                number,
                pts: Some((number as i64 - 1) * 1000),
                dts: None,
                presentation_tick: Some((number as i64 - 1) * 1000),
                duration_tick: Some(1000),
                timestamp_source: TimestampSource::PresentationTimestamp,
                duration_source: DurationSource::DecodedFrame,
                keyframe_candidate: Some(number == 1 || number == 5),
                picture_type: None,
                width: None,
                height: None,
                pixel_format: None,
            })
            .collect();
        let index = FrameIndex::new(
            "test".into(),
            "test".into(),
            0,
            Some(TimeBase {
                numerator: 1,
                denominator: 24000,
            }),
            frames,
        );
        let first = Selection::new(&index, 1, 4).unwrap();
        assert_eq!(first.ticks, [0, 1000, 2000, 3000]);
        assert_eq!(first.next, Some(4000));
        assert_eq!(Selection::new(&index, 5, 8).unwrap().next, None);
        assert!(Selection::new(&index, 2, 4).is_err());
        assert!(Selection::new(&index, 1, 3).is_err());
        assert!(Selection::new(&index, 1, 5).is_err());
    }
}
