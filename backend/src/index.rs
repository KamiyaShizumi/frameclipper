// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{CONTRACT_VERSION, Failure, Result};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::cmp::Ordering;
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read};
use std::sync::Arc;

pub(crate) const MAX_INDEX_FRAMES: usize = 500_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TimeBase {
    pub numerator: u32,
    pub denominator: u32,
}

impl TimeBase {
    pub fn parse(value: &str) -> Option<Self> {
        let (numerator, denominator) = value.split_once('/')?;
        let numerator = numerator.parse::<i32>().ok()?.try_into().ok()?;
        let denominator = denominator.parse::<i32>().ok()?.try_into().ok()?;
        (numerator > 0 && denominator > 0).then_some(Self {
            numerator,
            denominator,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TimestampSource {
    PresentationTimestamp,
    DecoderBestEffort,
    Missing,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DurationSource {
    DecodedFrame,
    NextPresentationTimestamp,
    BoundedByNextPresentationTimestamp,
    Missing,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Frame {
    pub number: usize,
    #[serde(
        serialize_with = "serialize_ticks",
        deserialize_with = "deserialize_ticks"
    )]
    pub pts: Option<i64>,
    #[serde(
        serialize_with = "serialize_ticks",
        deserialize_with = "deserialize_ticks"
    )]
    pub dts: Option<i64>,
    #[serde(
        serialize_with = "serialize_ticks",
        deserialize_with = "deserialize_ticks"
    )]
    pub presentation_tick: Option<i64>,
    #[serde(
        serialize_with = "serialize_ticks",
        deserialize_with = "deserialize_ticks"
    )]
    pub duration_tick: Option<i64>,
    pub timestamp_source: TimestampSource,
    pub duration_source: DurationSource,
    pub keyframe_candidate: Option<bool>,
    pub picture_type: Option<Arc<str>>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub pixel_format: Option<Arc<str>>,
}

fn serialize_ticks<S: Serializer>(
    ticks: &Option<i64>,
    serializer: S,
) -> std::result::Result<S::Ok, S::Error> {
    ticks.map(|value| value.to_string()).serialize(serializer)
}

fn deserialize_ticks<'de, D: Deserializer<'de>>(
    input: D,
) -> std::result::Result<Option<i64>, D::Error> {
    Option::<String>::deserialize(input)?
        .map(|value| value.parse().map_err(serde::de::Error::custom))
        .transpose()
}

pub(crate) fn time_nanos(input: &str) -> Result<i128> {
    let time = DecimalTime::parse(input)?;
    Ok(time.amount * (1_000_000_000 / time.scale))
}

impl Frame {
    fn end(&self) -> Option<i128> {
        Some(i128::from(self.presentation_tick?) + i128::from(self.duration_tick?))
    }
}

#[derive(Debug, Serialize)]
pub struct FrameIndex {
    pub contract_version: u32,
    pub source_sha256: String,
    pub tool_version: String,
    pub stream_index: u32,
    pub time_base: Option<TimeBase>,
    #[serde(serialize_with = "serialize_ticks")]
    pub origin_tick: Option<i64>,
    pub ordered_timestamps: bool,
    #[serde(skip)]
    stable_format_through: usize,
    #[serde(skip)]
    pub(crate) complete: bool,
    frames: Vec<Frame>,
}

#[derive(Debug, Serialize)]
pub struct FrameRange<'a> {
    pub first: &'a Frame,
    pub last: &'a Frame,
    pub count: usize,
    pub start_tick: Option<String>,
    pub exclusive_end_tick: Option<String>,
}

impl FrameIndex {
    pub(crate) fn new(
        source_sha256: String,
        tool_version: String,
        stream_index: u32,
        time_base: Option<TimeBase>,
        mut frames: Vec<Frame>,
    ) -> Self {
        let origin_tick = frames.first().and_then(|frame| frame.presentation_tick);
        let ordered_timestamps = origin_tick.is_some() && frames.windows(2).all(|pair| {
            matches!((pair[0].presentation_tick, pair[1].presentation_tick), (Some(first), Some(second)) if first <= second)
        });
        if ordered_timestamps {
            infer_durations(&mut frames);
        }
        let stable_format_through = frames.first().map_or(0, |first| {
            let format = (first.width, first.height, &first.pixel_format);
            frames
                .iter()
                .take_while(|frame| (frame.width, frame.height, &frame.pixel_format) == format)
                .count()
        });
        Self {
            contract_version: CONTRACT_VERSION,
            source_sha256,
            tool_version,
            stream_index,
            time_base,
            origin_tick,
            ordered_timestamps,
            stable_format_through,
            complete: true,
            frames,
        }
    }

    pub fn frames(&self) -> &[Frame] {
        &self.frames
    }

    pub fn frame(&self, number: usize) -> Result<&Frame> {
        number
            .checked_sub(1)
            .and_then(|position| self.frames.get(position))
            .ok_or_else(|| {
                Failure::new(
                    "frame_out_of_range",
                    "The frame number is outside the decoded index.",
                )
            })
    }

    pub(crate) fn frame_for_decode(&self, number: usize) -> Result<&Frame> {
        let frame = self.frame(number)?;
        // FFmpeg can reset its frame ordinal when the filter sees a different format.
        if number > self.stable_format_through {
            return Err(Failure::new(
                "frame_format_changed",
                "The frame selector requires a stable frame size and pixel format through the target frame.",
            ));
        }
        Ok(frame)
    }

    pub fn frame_at_time(&self, input: &str, allow_exact_end: bool) -> Result<&Frame> {
        let time = DecimalTime::parse(input)?;
        let (Some(time_base), Some(origin), true) =
            (self.time_base, self.origin_tick, self.ordered_timestamps)
        else {
            return Err(Failure::new(
                "timeline_unresolved",
                "The presentation timeline is unavailable. Use a frame number.",
            ));
        };
        if self
            .frames
            .iter()
            .any(|frame| frame.timestamp_source == TimestampSource::DecoderBestEffort)
        {
            return Err(Failure::new(
                "timeline_inferred",
                "The decoder estimated some presentation timestamps. Use a frame number.",
            ));
        }
        let mut match_frame = None;
        let mut uncertain = false;
        for frame in &self.frames {
            let Some(start) = frame.presentation_tick else {
                continue;
            };
            let to_start = time.compare(i128::from(start), origin, time_base);
            if to_start == Ordering::Less {
                break;
            }
            if frame.end().is_none() && to_start == Ordering::Greater {
                uncertain = true;
            }
            let active = to_start == Ordering::Equal
                || frame
                    .end()
                    .is_some_and(|end| time.compare(end, origin, time_base) == Ordering::Less);
            if active && match_frame.replace(frame).is_some() {
                return Err(Failure::new(
                    "timestamp_ambiguous",
                    "More than one frame is active at this time. Use a frame number.",
                ));
            }
        }
        if uncertain {
            return Err(Failure::new(
                "frame_duration_unresolved",
                "A frame duration could not be determined. Use a frame number.",
            ));
        }
        if let Some(frame) = match_frame {
            return Ok(frame);
        }
        let final_frame = self.frames.last().expect("the timeline has an origin");
        if let Some(end) = final_frame.end() {
            let compare_end = time.compare(end, origin, time_base);
            if allow_exact_end && compare_end == Ordering::Equal {
                return Ok(final_frame);
            }
            if compare_end != Ordering::Less {
                return Err(Failure::new(
                    "time_out_of_range",
                    "The time is outside the video presentation interval.",
                ));
            }
        }
        Err(Failure::new(
            "timeline_gap",
            "No decoded frame is active at this time.",
        ))
    }

    pub fn range(&self, first: usize, last: usize) -> Result<FrameRange<'_>> {
        let first = self.frame(first)?;
        let last = self.frame(last)?;
        if last.number < first.number {
            return Err(Failure::new(
                "range_reversed",
                "The end frame precedes the start frame.",
            ));
        }
        Ok(FrameRange {
            first,
            last,
            count: last.number - first.number + 1,
            start_tick: first.presentation_tick.map(|tick| tick.to_string()),
            exclusive_end_tick: last.end().map(|tick| tick.to_string()),
        })
    }
}

fn infer_durations(frames: &mut [Frame]) {
    let mut first = 0;
    while first < frames.len() {
        let start = frames[first].presentation_tick;
        let end = first
            + 1
            + frames[first + 1..]
                .iter()
                .take_while(|frame| frame.presentation_tick == start)
                .count();
        let next_interval = frames
            .get(end)
            .and_then(|next| next.presentation_tick)
            .zip(start)
            .and_then(|(next, start)| next.checked_sub(start));
        if let Some(interval) = next_interval {
            for frame in &mut frames[first..end] {
                if frame.duration_tick.is_none() {
                    frame.duration_tick = Some(interval);
                    frame.duration_source = DurationSource::NextPresentationTimestamp;
                } else if frame
                    .duration_tick
                    .is_some_and(|duration| duration > interval)
                {
                    frame.duration_tick = Some(interval);
                    frame.duration_source = DurationSource::BoundedByNextPresentationTimestamp;
                }
            }
        }
        first = end;
    }
}

struct DecimalTime {
    amount: i128,
    scale: i128,
}

impl DecimalTime {
    fn parse(input: &str) -> Result<Self> {
        let invalid = || {
            Failure::new(
                "invalid_time",
                "Use decimal seconds or HH:MM:SS with up to nine decimal places.",
            )
        };
        let (whole, fraction) = input.trim().split_once('.').unwrap_or((input.trim(), ""));
        let parse = |part: &str| -> Result<u64> {
            if part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()) {
                return Err(invalid());
            }
            part.parse::<u64>().map_err(|_| invalid())
        };
        let seconds = match whole.split(':').collect::<Vec<_>>().as_slice() {
            [single] => parse(single)?,
            [hours, minutes, seconds] if minutes.len() == 2 && seconds.len() == 2 => {
                let (hours, minutes, seconds) = (parse(hours)?, parse(minutes)?, parse(seconds)?);
                if minutes >= 60 || seconds >= 60 {
                    return Err(invalid());
                }
                hours
                    .checked_mul(3600)
                    .and_then(|value| value.checked_add(minutes * 60 + seconds))
                    .ok_or_else(invalid)?
            }
            _ => return Err(invalid()),
        };
        if seconds > i64::MAX as u64
            || fraction.len() > 9
            || (fraction.is_empty() && input.trim().ends_with('.'))
        {
            return Err(invalid());
        }
        let scale = 10_i128.pow(fraction.len() as u32);
        let fractional = if fraction.is_empty() {
            0
        } else {
            i128::from(parse(fraction)?)
        };
        Ok(Self {
            amount: i128::from(seconds) * scale + fractional,
            scale,
        })
    }

    fn compare(&self, tick: i128, origin: i64, time_base: TimeBase) -> Ordering {
        // The i64 tick, i32 time base and nine decimal places fit in i128.
        let input = self.amount * i128::from(time_base.denominator);
        let boundary = (tick - i128::from(origin)) * i128::from(time_base.numerator) * self.scale;
        input.cmp(&boundary)
    }
}

pub(crate) fn scan_frames(
    output: &mut dyn Read,
    stream_index: u32,
    frame_limit: usize,
    output_limit_reached: Option<&std::sync::atomic::AtomicBool>,
    mut report_frame: impl FnMut(Frame),
) -> Result<()> {
    let mut reader = BufReader::new(output);
    let mut count = 0;
    let mut line = Vec::new();
    let mut labels = HashSet::new();
    loop {
        line.clear();
        let bytes = reader.by_ref().take(4097).read_until(b'\n', &mut line)?;
        if bytes == 0 {
            break;
        }
        // The writer can expand nested HDR/Dolby Vision sections alongside the
        // selected frame fields. Discard that suffix without allocating for it.
        if let Some(position) = line
            .iter()
            .enumerate()
            .filter(|(_, byte)| **byte == b'|')
            .find(|(position, _)| {
                let field = &line[position + 1..];
                [
                    b"side_datum".as_slice(),
                    b"side_data",
                    b"component_entry/",
                    b"piece_entry/",
                ]
                .iter()
                .any(|prefix| field.starts_with(prefix))
            })
            .map(|(position, _)| position)
        {
            if line.last() != Some(&b'\n') {
                reader.skip_until(b'\n')?;
            }
            line.truncate(position);
        } else if bytes > 4096 {
            return Err(Failure::new(
                "frame_record_limit",
                "A decoder frame record exceeded the size limit.",
            ));
        }
        let line = std::str::from_utf8(&line)
            .map_err(|error| Failure::new("frame_record_invalid", error.to_string()))?;
        let Some(fields) = line.trim_end().strip_prefix("frame|") else {
            continue;
        };
        if count >= frame_limit {
            if let Some(limit) = output_limit_reached {
                limit.store(true, std::sync::atomic::Ordering::Release);
                break;
            }
            return Err(Failure::new(
                "frame_index_limit",
                "The index supports up to 500,000 frames.",
            ));
        }
        count += 1;
        report_frame(parse_frame(fields, stream_index, count, &mut labels)?);
    }
    if count == 0 {
        return Err(Failure::new(
            "no_decoded_frames",
            "The selected stream returned no decoded frames.",
        ));
    }
    Ok(())
}

fn parse_optional<T: std::str::FromStr>(value: &str) -> Result<Option<T>> {
    if value == "N/A" {
        return Ok(None);
    }
    value.parse().map(Some).map_err(|_| {
        Failure::new(
            "frame_record_invalid",
            "The media tool returned an invalid frame field.",
        )
    })
}

pub(crate) fn shared_label(pool: &mut HashSet<Arc<str>>, value: &str) -> Arc<str> {
    if let Some(label) = pool.get(value) {
        return Arc::clone(label);
    }
    let label: Arc<str> = Arc::from(value);
    pool.insert(Arc::clone(&label));
    label
}

fn parse_frame(
    fields: &str,
    stream_index: u32,
    number: usize,
    labels: &mut HashSet<Arc<str>>,
) -> Result<Frame> {
    let mut frame = Frame {
        number,
        pts: None,
        dts: None,
        presentation_tick: None,
        duration_tick: None,
        timestamp_source: TimestampSource::Missing,
        duration_source: DurationSource::Missing,
        keyframe_candidate: None,
        picture_type: None,
        width: None,
        height: None,
        pixel_format: None,
    };
    let mut best_effort = None;
    let mut reported_stream = None;
    for (key, value) in fields.split('|').filter_map(|field| field.split_once('=')) {
        match key {
            "stream_index" => reported_stream = parse_optional(value)?,
            "pts" => frame.pts = parse_optional(value)?,
            "pkt_dts" => frame.dts = parse_optional(value)?,
            "best_effort_timestamp" => best_effort = parse_optional(value)?,
            "duration" => {
                frame.duration_tick = parse_optional(value)?.filter(|duration| *duration > 0)
            }
            "key_frame" => {
                frame.keyframe_candidate = parse_optional::<u8>(value)?.map(|flag| flag != 0)
            }
            "pict_type" => frame.picture_type = Some(shared_label(labels, value)),
            "width" => frame.width = parse_optional(value)?,
            "height" => frame.height = parse_optional(value)?,
            "pix_fmt" => frame.pixel_format = Some(shared_label(labels, value)),
            _ => {}
        }
    }
    if reported_stream != Some(stream_index) {
        return Err(Failure::new(
            "frame_stream_mismatch",
            "The media tool returned a frame from an unexpected stream.",
        ));
    }
    frame.presentation_tick = frame.pts.or(best_effort);
    frame.timestamp_source = match (frame.pts, best_effort) {
        (Some(_), _) => TimestampSource::PresentationTimestamp,
        (None, Some(_)) => TimestampSource::DecoderBestEffort,
        _ => TimestampSource::Missing,
    };
    if frame.duration_tick.is_some() {
        frame.duration_source = DurationSource::DecodedFrame;
    }
    Ok(frame)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index(records: &[&str]) -> FrameIndex {
        let input = records
            .iter()
            .map(|record| format!("frame|stream_index=7|{record}\n"))
            .collect::<String>();
        let mut frames = Vec::new();
        scan_frames(&mut input.as_bytes(), 7, MAX_INDEX_FRAMES, None, |frame| {
            frames.push(frame)
        })
        .unwrap();
        FrameIndex::new(
            "fixture".into(),
            "fixture".into(),
            7,
            TimeBase::parse("1/1000"),
            frames,
        )
    }

    #[test]
    fn discards_long_nested_hdr_metadata_and_keeps_scanning_frames() {
        let tail = "x".repeat(32_768);
        let frames = index(&[
            &format!(
                "pts=0|width=3840|height=2160|pix_fmt=yuv420p10le|side_datum/dolby_vision_metadata:detail={tail}"
            ),
            "pts=42|width=3840|height=2160|pix_fmt=yuv420p10le",
        ]);
        assert_eq!(frames.frames().len(), 2);
        assert_eq!(frames.frame_for_decode(2).unwrap().pts, Some(42));
    }

    #[test]
    fn repeated_labels_share_storage_and_decode_stops_at_first_format_change() {
        let frames = index(&[
            "width=160|height=96|pix_fmt=yuv420p|pict_type=I",
            "width=160|height=96|pix_fmt=yuv420p|pict_type=I",
            "width=320|height=96|pix_fmt=yuv420p|pict_type=I",
            "width=160|height=96|pix_fmt=yuv420p|pict_type=I",
        ]);
        let first = frames.frame_for_decode(1).unwrap();
        let second = frames.frame_for_decode(2).unwrap();
        assert!(Arc::ptr_eq(
            first.pixel_format.as_ref().unwrap(),
            second.pixel_format.as_ref().unwrap()
        ));
        assert!(Arc::ptr_eq(
            first.picture_type.as_ref().unwrap(),
            second.picture_type.as_ref().unwrap()
        ));
        assert_eq!(
            frames.frame_for_decode(3).unwrap_err().code,
            "frame_format_changed"
        );
        assert_eq!(
            frames.frame_for_decode(4).unwrap_err().code,
            "frame_format_changed"
        );
        assert_eq!(
            frames.frame_for_decode(5).unwrap_err().code,
            "frame_out_of_range"
        );
    }

    #[test]
    fn nonzero_origin_and_exact_boundaries_use_rational_time() {
        let frames = index(&["pts=-200|duration=140", "pts=-100", "pts=100|duration=100"]);
        assert_eq!(
            frames.frame_at_time("0.099999999", false).unwrap().number,
            1
        );
        assert_eq!(
            frames.frame_at_time("00:00:00.100", false).unwrap().number,
            2
        );
        assert_eq!(frames.frame_at_time("0.3", false).unwrap().number, 3);
        assert_eq!(
            frames.frame_at_time("0.4", false).unwrap_err().code,
            "time_out_of_range"
        );
        assert_eq!(frames.frame_at_time("0.4", true).unwrap().number, 3);
        assert_eq!(
            frames.frame(1).unwrap().duration_source,
            DurationSource::BoundedByNextPresentationTimestamp
        );
        assert_eq!(
            frames.frame(2).unwrap().duration_source,
            DurationSource::NextPresentationTimestamp
        );
    }

    #[test]
    fn duplicate_missing_and_gapped_timestamps_are_distinct() {
        let frames = index(&[
            "pts=100|duration=40",
            "pts=100|duration=40",
            "pts=200|duration=50",
        ]);
        assert_eq!(
            frames.frame_at_time("0.01", false).unwrap_err().code,
            "timestamp_ambiguous"
        );
        assert_eq!(
            frames.frame_at_time("0.05", false).unwrap_err().code,
            "timeline_gap"
        );
        assert_eq!(frames.frame(2).unwrap().number, 2);
        let frames = index(&["pts=100|duration=40", "duration=40"]);
        assert_eq!(
            frames.frame_at_time("0", false).unwrap_err().code,
            "timeline_unresolved"
        );
        assert_eq!(
            frames.frame(2).unwrap().timestamp_source,
            TimestampSource::Missing
        );
        let frames = index(&[
            "pts=100|duration=40",
            "best_effort_timestamp=140|duration=40",
        ]);
        assert_eq!(
            frames.frame_at_time("0.04", false).unwrap_err().code,
            "timeline_inferred"
        );
        assert_eq!(
            frames.frame(2).unwrap().timestamp_source,
            TimestampSource::DecoderBestEffort
        );
    }

    #[test]
    fn inclusive_ranges_and_invalid_inputs_are_reported() {
        let owned = (0..1800)
            .map(|tick| format!("pts={tick}|duration=1"))
            .collect::<Vec<_>>();
        let records = owned.iter().map(String::as_str).collect::<Vec<_>>();
        let frames = index(&records);
        let first = frames.frame_at_time("1.199", true).unwrap();
        let last = frames.frame_at_time("1.799", true).unwrap();
        let range = frames.range(first.number, last.number).unwrap();
        assert_eq!(range.count, 601);
        assert_eq!(range.exclusive_end_tick.as_deref(), Some("1800"));
        assert_eq!(frames.range(1, 1).unwrap().count, 1);
        assert_eq!(frames.range(5, 2).unwrap_err().code, "range_reversed");
        assert_eq!(frames.frame(0).unwrap_err().code, "frame_out_of_range");
        assert_eq!(
            frames.frame_at_time("00:60:00", false).unwrap_err().code,
            "invalid_time"
        );
        assert_eq!(
            frames.frame_at_time("-0.1", false).unwrap_err().code,
            "invalid_time"
        );
    }
}
