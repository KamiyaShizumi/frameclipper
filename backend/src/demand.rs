// SPDX-License-Identifier: GPL-3.0-or-later

use crate::index::time_nanos;
use crate::index_cache::{IndexCache, cache_key};
use crate::media::{PreviewPosition, ScanSlice, Stream};
use crate::{Cancellation, Failure, Frame, FrameIndex, MediaSource, Result, TimeBase, Tools};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;

const SECOND_US: i64 = 1_000_000;
const HEAD_FRAMES: usize = 12;
const WINDOW_FRAMES: usize = 4096;
const LOCAL_TIMEOUT: Duration = Duration::from_secs(17);
const TAIL_CACHE_LABEL: &str = "tail-checked";

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub(crate) enum Address {
    Frame { number: usize },
    Time { text: String },
    Relative { request_id: String, offset: i32 },
    Last,
}

pub(crate) fn unconfirmed() -> Failure {
    Failure::new(
        "index_seek_unconfirmed",
        "The target frame could not be verified within the scanned interval.",
    )
}

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Coverage {
    start_us: Option<i64>,
    origin_tick: Option<i64>,
    first_absolute: Option<usize>,
    eof: bool,
}

#[derive(Deserialize, Serialize)]
struct Record<Frames> {
    coverage: Coverage,
    frames: Frames,
}

struct Window {
    coverage: Coverage,
    index: FrameIndex,
}

impl Window {
    fn new(source: &MediaSource, stream: u32, mut data: Record<Vec<Frame>>) -> Result<Self> {
        for (index, frame) in data.frames.iter_mut().enumerate() {
            frame.number = index + 1;
        }
        let mut index = Tools::finish_index(source, stream, data.frames, data.coverage.eof)?;
        index.origin_tick = data.coverage.origin_tick;
        Ok(Self {
            coverage: data.coverage,
            index,
        })
    }

    fn position(&self, time: &str) -> Result<usize> {
        let frame = self.index.frame_at_time(time, self.coverage.eof)?;
        let position = frame.number - 1;
        // Seek can start after a leading B-frame. Require a decoded predecessor
        // and successor where the slice does not reach a known stream boundary.
        if (position == 0 && self.coverage.start_us.is_some())
            || (frame.number == self.index.frames().len() && !self.coverage.eof)
        {
            return Err(unconfirmed());
        }
        Ok(position)
    }

    fn absolute(&self, position: usize) -> Option<usize> {
        self.coverage.first_absolute?.checked_add(position)
    }
}

pub(crate) struct DemandSelection {
    window: Arc<Window>,
    position: usize,
    pub(crate) cache_hit: bool,
}

impl DemandSelection {
    pub(crate) fn frame(&self) -> Result<Frame> {
        let mut frame = self
            .window
            .index
            .frame_for_decode(self.position + 1)?
            .clone();
        if let Some(number) = self.absolute() {
            frame.number = number;
        }
        Ok(frame)
    }

    pub(crate) fn absolute(&self) -> Option<usize> {
        self.window.absolute(self.position)
    }

    pub(crate) fn origin(&self) -> Option<i64> {
        self.window.coverage.origin_tick
    }

    pub(crate) fn time_base(&self) -> Option<TimeBase> {
        self.window.index.time_base
    }

    pub(crate) fn render_position(&self) -> Result<PreviewPosition> {
        if self.absolute().is_some() && self.window.coverage.start_us.is_none() {
            return Ok(PreviewPosition::Ordinal);
        }
        let frame = self.window.index.frame_for_decode(self.position + 1)?;
        let pts = frame
            .pts
            .filter(|pts| frame.presentation_tick == Some(*pts))
            .ok_or_else(unconfirmed)?;
        if self
            .window
            .index
            .frames()
            .iter()
            .filter(|candidate| candidate.pts == Some(pts))
            .count()
            != 1
        {
            return Err(unconfirmed());
        }
        Ok(PreviewPosition::Timestamp {
            start_us: self.window.coverage.start_us,
            time_base: self.time_base().ok_or_else(unconfirmed)?,
            pts,
        })
    }

    pub(crate) fn recovery_position(&self, position: PreviewPosition) -> Option<PreviewPosition> {
        let PreviewPosition::Timestamp {
            start_us: Some(start_us),
            time_base,
            pts,
        } = position
        else {
            return None;
        };
        let target_us =
            i64::try_from(tick_nanos(i128::from(pts), time_base).div_euclid(1000)).ok()?;
        let near = target_us.saturating_sub(250_000);
        let retry = if near > start_us {
            Some(near)
        } else {
            Some(start_us.saturating_sub(3 * SECOND_US)).filter(|&start| start > 0)
        };
        Some(PreviewPosition::Timestamp {
            start_us: retry,
            time_base,
            pts,
        })
    }

    pub(crate) fn is_eof(&self) -> bool {
        self.window.coverage.eof && self.position + 1 == self.window.index.frames().len()
    }
}

#[derive(Default)]
pub(crate) struct DemandState {
    stream_key: String,
    windows: VecDeque<(String, Arc<Window>)>,
    anchors: VecDeque<(String, Arc<Window>, usize)>,
}

pub(crate) struct DemandContext<'a> {
    pub(crate) cache: &'a IndexCache,
    pub(crate) tools: &'a Tools,
    pub(crate) source: &'a MediaSource,
    pub(crate) stream: u32,
    pub(crate) cancellation: &'a Cancellation,
    pub(crate) progress: &'a (dyn Fn(usize) + Sync),
}

fn seconds(nanos: i128) -> String {
    format!("{}.{:09}", nanos / 1_000_000_000, nanos % 1_000_000_000)
}

fn tick_nanos(tick: i128, base: TimeBase) -> i128 {
    (tick * i128::from(base.numerator) * 1_000_000_000).div_euclid(i128::from(base.denominator))
}

fn estimated_end(source: &MediaSource, stream: &Stream, origin_nanos: i128) -> Option<i128> {
    let duration =
        |value: &serde_json::Value| value.as_str().and_then(|value| time_nanos(value).ok());
    duration(&stream.details["duration"])
        .map(|duration| origin_nanos + duration)
        .or_else(|| duration(&stream.details["tags"]["DURATION"]))
        .filter(|&end| end > origin_nanos)
        .or_else(|| duration(&source.format["duration"]).map(|duration| origin_nanos + duration))
}

fn declared_video_end(stream: &Stream, origin: i64, base: TimeBase) -> Option<i128> {
    if let Some(duration) = stream.details["duration_ts"]
        .as_i64()
        .filter(|&ticks| ticks > 0)
    {
        let start = stream.details["start_pts"].as_i64().unwrap_or(origin);
        return Some(tick_nanos(i128::from(start) + i128::from(duration), base));
    }
    stream.details["tags"]["DURATION"]
        .as_str()
        .and_then(|value| time_nanos(value).ok())
        .filter(|&end| end > tick_nanos(i128::from(origin), base))
}

fn reaches_video_end(frame: &Frame, base: TimeBase, declared_end: i128) -> bool {
    frame
        .presentation_tick
        .zip(frame.duration_tick)
        .is_some_and(|(pts, duration)| {
            tick_nanos(i128::from(pts) + i128::from(duration), base) >= declared_end
        })
}

impl DemandState {
    pub(crate) fn remember_frame(
        &mut self,
        cx: &DemandContext<'_>,
        request_id: String,
        frame: Frame,
        origin_tick: Option<i64>,
    ) -> Result<()> {
        self.use_source(cx)?;
        let first_absolute = Some(frame.number);
        let window = Arc::new(Window::new(
            cx.source,
            cx.stream,
            Record {
                coverage: Coverage {
                    start_us: None,
                    origin_tick,
                    first_absolute,
                    eof: false,
                },
                frames: vec![frame],
            },
        )?);
        self.remember(
            request_id,
            DemandSelection {
                window,
                position: 0,
                cache_hit: true,
            },
        );
        Ok(())
    }

    pub(crate) fn remember(&mut self, request_id: String, selected: DemandSelection) {
        self.anchors
            .push_front((request_id, selected.window, selected.position));
        self.anchors.truncate(8);
    }

    fn use_source(&mut self, cx: &DemandContext<'_>) -> Result<()> {
        let key = cache_key((
            4u32,
            &cx.source.identity,
            &cx.source.tool_version,
            cx.stream,
        ))?;
        if self.stream_key != key {
            self.stream_key = key;
            self.windows.clear();
            self.anchors.clear();
        }
        Ok(())
    }

    pub(crate) fn locate(
        &mut self,
        cx: &DemandContext<'_>,
        address: Address,
        wider: bool,
    ) -> Result<DemandSelection> {
        self.use_source(cx)?;
        cx.source.identity.recheck_metadata()?;
        match address {
            Address::Frame { number } => self.ordinal(cx, number),
            Address::Time { text } => self.time(cx, &text, wider, 0),
            Address::Relative { request_id, offset } => {
                self.relative(cx, &request_id, offset, wider)
            }
            Address::Last => self.tail(cx, wider),
        }
    }

    pub(crate) fn fresh_first(&mut self, cx: &DemandContext<'_>) -> Result<DemandSelection> {
        self.use_source(cx)?;
        Ok(DemandSelection {
            window: self.scan_head(cx)?,
            position: 0,
            cache_hit: false,
        })
    }

    fn stored(&mut self, cx: &DemandContext<'_>, label: &str) -> Option<Arc<Window>> {
        if let Some((_, window)) = self.windows.iter().find(|(key, _)| key == label) {
            return Some(Arc::clone(window));
        }
        let key = cache_key((&self.stream_key, label)).ok()?;
        let data: Record<Vec<Frame>> = cx.cache.read(&key)?;
        if data.frames.is_empty() || data.frames.len() > WINDOW_FRAMES {
            return None;
        }
        let window = Arc::new(Window::new(cx.source, cx.stream, data).ok()?);
        self.keep(label, Arc::clone(&window));
        Some(window)
    }

    fn keep(&mut self, label: &str, window: Arc<Window>) {
        self.windows.retain(|(key, _)| key != label);
        self.windows.push_front((label.to_owned(), window));
        self.windows.truncate(6);
    }

    fn scan(
        &self,
        cx: &DemandContext<'_>,
        slice: ScanSlice,
        mut coverage: Coverage,
    ) -> Result<Window> {
        let (frames, eof) =
            cx.tools
                .scan_slice(cx.source, cx.stream, cx.cancellation, &slice, cx.progress)?;
        coverage.eof = eof;
        if coverage.start_us.is_none() && coverage.origin_tick.is_none() && frames[0].number == 1 {
            coverage.origin_tick = frames[0].presentation_tick;
        }
        if coverage.start_us.is_none() && coverage.first_absolute.is_some() {
            coverage.first_absolute = Some(frames[0].number);
        }
        Window::new(cx.source, cx.stream, Record { coverage, frames })
    }

    fn save(&mut self, cx: &DemandContext<'_>, label: &str, window: Arc<Window>) {
        if let Ok(key) = cache_key((&self.stream_key, label)) {
            let _ = cx.cache.store(
                &key,
                &Record {
                    coverage: window.coverage,
                    frames: window.index.frames(),
                },
            );
        }
        self.keep(label, window);
    }

    fn head(&mut self, cx: &DemandContext<'_>) -> Result<(Arc<Window>, bool)> {
        if let Some(window) = self.stored(cx, "head") {
            return Ok((window, true));
        }
        Ok((self.scan_head(cx)?, false))
    }

    fn scan_head(&mut self, cx: &DemandContext<'_>) -> Result<Arc<Window>> {
        let window = Arc::new(self.scan(
            cx,
            ScanSlice {
                start_us: None,
                end_us: None,
                limit: HEAD_FRAMES,
                retain: HEAD_FRAMES,
                timeout: Some(LOCAL_TIMEOUT),
            },
            Coverage {
                start_us: None,
                origin_tick: None,
                first_absolute: Some(1),
                eof: false,
            },
        )?);
        self.save(cx, "head", Arc::clone(&window));
        Ok(window)
    }

    fn ordinal(&mut self, cx: &DemandContext<'_>, number: usize) -> Result<DemandSelection> {
        if number == 0 {
            return Err(Failure::new(
                "frame_out_of_range",
                "Frame numbers begin at one.",
            ));
        }
        let (head, cache_hit) = self.head(cx)?;
        if number <= head.index.frames().len() {
            return Ok(DemandSelection {
                window: head,
                position: number - 1,
                cache_hit,
            });
        }
        let label = format!("frame-{number}");
        if let Some(window) = self.stored(cx, &label) {
            let position = window.index.frames().len() - 1;
            if window.absolute(position) == Some(number) {
                return Ok(DemandSelection {
                    window,
                    position,
                    cache_hit: true,
                });
            }
        }
        if head.coverage.eof {
            return Err(Failure::new(
                "frame_out_of_range",
                "The video ended before the requested frame.",
            ));
        }
        let retain = number.min(64);
        let origin_tick = head.coverage.origin_tick;
        let window = Arc::new(self.scan(
            cx,
            ScanSlice {
                start_us: None,
                end_us: None,
                limit: number,
                retain,
                timeout: None,
            },
            Coverage {
                start_us: None,
                origin_tick,
                first_absolute: Some(1),
                eof: false,
            },
        )?);
        let position = window.index.frames().len() - 1;
        if window.absolute(position) != Some(number) {
            return Err(Failure::new(
                "frame_out_of_range",
                "The video ended before the requested frame.",
            ));
        }
        self.save(cx, &label, Arc::clone(&window));
        Ok(DemandSelection {
            window,
            position,
            cache_hit: false,
        })
    }

    fn time(
        &mut self,
        cx: &DemandContext<'_>,
        text: &str,
        wider: bool,
        neighbors: i32,
    ) -> Result<DemandSelection> {
        let nanos = time_nanos(text)?;
        let stream = Tools::video_stream(cx.source, cx.stream)?;
        let base = stream.time_base.ok_or_else(unconfirmed)?;
        let label = format!("time-{}", nanos / 2_000_000_000);
        if !wider
            && let Some(window) = self.stored(cx, &label)
            && let Ok(position) = offset_position(&window, text, neighbors)
        {
            return Ok(DemandSelection {
                window,
                position,
                cache_hit: true,
            });
        }
        if !wider {
            for (_, window) in &self.windows {
                if let Ok(position) = offset_position(window, text, neighbors) {
                    return Ok(DemandSelection {
                        window: Arc::clone(window),
                        position,
                        cache_hit: true,
                    });
                }
            }
        }
        let (head, head_hit) = self.head(cx)?;
        if let Ok(position) = offset_position(&head, text, neighbors) {
            return Ok(DemandSelection {
                window: head,
                position,
                cache_hit: head_hit,
            });
        }
        let origin_tick = head.coverage.origin_tick.ok_or_else(unconfirmed)?;
        let origin_nanos = tick_nanos(i128::from(origin_tick), base);
        let target = origin_nanos + nanos;
        if estimated_end(cx.source, stream, origin_nanos)
            .is_some_and(|end| target >= end - 3_000_000_000)
        {
            match self.tail(cx, wider) {
                Ok(tail) => match offset_position(&tail.window, text, neighbors) {
                    Ok(position) => return Ok(DemandSelection { position, ..tail }),
                    Err(error) if error.code == "time_out_of_range" => return Err(error),
                    Err(_) => {}
                },
                Err(error) if error.code != "index_seek_unconfirmed" => return Err(error),
                Err(_) => {}
            }
        }
        let micros = i64::try_from(target.div_euclid(1000)).map_err(|_| unconfirmed())?;
        let depths: &[i64] = if wider { &[12, 30, 70] } else { &[2, 6] };
        for depth in depths {
            cx.cancellation.check()?;
            let start_us = Some(micros.saturating_sub(depth * SECOND_US)).filter(|&time| time > 0);
            let end_us = Some(micros.saturating_add((depth / 2) * SECOND_US));
            match self.scan(
                cx,
                ScanSlice {
                    start_us,
                    end_us,
                    limit: WINDOW_FRAMES,
                    retain: WINDOW_FRAMES,
                    timeout: Some(LOCAL_TIMEOUT),
                },
                Coverage {
                    start_us,
                    origin_tick: Some(origin_tick),
                    first_absolute: start_us.is_none().then_some(1),
                    eof: false,
                },
            ) {
                Ok(window) => {
                    if let Ok(position) = offset_position(&window, text, neighbors) {
                        let window = Arc::new(window);
                        self.save(cx, &label, Arc::clone(&window));
                        return Ok(DemandSelection {
                            window,
                            position,
                            cache_hit: false,
                        });
                    }
                    // If extending cannot make an ambiguous timestamp unique,
                    // preserve the specific exactness error for the caller.
                    if let Err(error) = window.index.frame_at_time(text, false)
                        && error.code == "timestamp_ambiguous"
                    {
                        return Err(error);
                    }
                }
                Err(error)
                    if [
                        "cancelled",
                        "source_changed",
                        "tool_start_failed",
                        "io_error",
                    ]
                    .contains(&error.code) =>
                {
                    return Err(error);
                }
                Err(_) => {}
            }
        }
        Err(unconfirmed())
    }

    fn relative(
        &mut self,
        cx: &DemandContext<'_>,
        request_id: &str,
        offset: i32,
        wider: bool,
    ) -> Result<DemandSelection> {
        if offset.unsigned_abs() > 120 {
            return Err(unconfirmed());
        }
        let (_, window, position) = self
            .anchors
            .iter()
            .find(|(id, _, _)| id == request_id)
            .ok_or_else(unconfirmed)?;
        let destination = position.saturating_add_signed(offset as isize);
        if (offset >= 0
            || position.checked_add_signed(offset as isize).is_some()
            || window.coverage.first_absolute == Some(1))
            && destination < window.index.frames().len()
        {
            return Ok(DemandSelection {
                window: Arc::clone(window),
                position: destination,
                cache_hit: true,
            });
        }
        if window.coverage.eof && offset > 0 {
            let position = window.index.frames().len() - 1;
            return Ok(DemandSelection {
                window: Arc::clone(window),
                position,
                cache_hit: true,
            });
        }
        let frame = &window.index.frames()[*position];
        let tick = frame.presentation_tick.ok_or_else(unconfirmed)?;
        let origin = window.coverage.origin_tick.ok_or_else(unconfirmed)?;
        let base = window.index.time_base.ok_or_else(unconfirmed)?;
        let nanos = -tick_nanos(i128::from(origin) - i128::from(tick), base);
        if nanos < 0 {
            return Err(unconfirmed());
        }
        self.time(cx, &seconds(nanos), wider, offset)
    }

    fn tail(&mut self, cx: &DemandContext<'_>, wider: bool) -> Result<DemandSelection> {
        if !wider
            && let Some(window) = self
                .stored(cx, TAIL_CACHE_LABEL)
                .filter(|window| window.coverage.eof)
        {
            let position = window.index.frames().len() - 1;
            return Ok(DemandSelection {
                window,
                position,
                cache_hit: true,
            });
        }
        let (head, cache_hit) = self.head(cx)?;
        let stream = Tools::video_stream(cx.source, cx.stream)?;
        let timing = head.coverage.origin_tick.zip(stream.time_base);
        let declared_end = timing.and_then(|(origin, base)| {
            declared_video_end(stream, origin, base).map(|end| (end, base))
        });
        let ends_early = |window: &Window| {
            declared_end.is_some_and(|(end, base)| {
                !reaches_video_end(window.index.frames().last().unwrap(), base, end)
            })
        };
        if head.coverage.eof && !ends_early(&head) {
            let position = head.index.frames().len() - 1;
            return Ok(DemandSelection {
                window: head,
                position,
                cache_hit,
            });
        }
        let (origin, base) = timing.ok_or_else(unconfirmed)?;
        let end = estimated_end(cx.source, stream, tick_nanos(i128::from(origin), base))
            .and_then(|end| i64::try_from(end.div_euclid(1000)).ok())
            .ok_or_else(unconfirmed)?;
        let depths: &[i64] = if wider { &[15, 35, 75] } else { &[0, 3, 6, 9] };
        let mut can_retry = true;
        for depth in depths {
            let start_us = Some(end.saturating_sub(depth * SECOND_US)).filter(|&time| time > 0);
            let scan = || {
                self.scan(
                    cx,
                    ScanSlice {
                        start_us,
                        end_us: None,
                        limit: WINDOW_FRAMES,
                        retain: WINDOW_FRAMES,
                        timeout: Some(LOCAL_TIMEOUT),
                    },
                    Coverage {
                        start_us,
                        origin_tick: Some(origin),
                        first_absolute: start_us.is_none().then_some(1),
                        eof: false,
                    },
                )
            };
            let mut attempt = scan();
            // A seek can return success with no frames or stop before the video end.
            // Retry a suspect scan once without caching its unconfirmed EOF.
            if can_retry
                && (attempt
                    .as_ref()
                    .is_ok_and(|window| window.coverage.eof && ends_early(window))
                    || (*depth > 0
                        && attempt
                            .as_ref()
                            .is_err_and(|error| error.code == "no_decoded_frames")))
            {
                can_retry = false;
                attempt = scan();
            }
            match attempt {
                Ok(window)
                    if window.coverage.eof
                        && !ends_early(&window)
                        && (start_us.is_none() || window.index.frames().len() > 1) =>
                {
                    let window = Arc::new(window);
                    let position = window.index.frames().len() - 1;
                    self.save(cx, TAIL_CACHE_LABEL, Arc::clone(&window));
                    return Ok(DemandSelection {
                        window,
                        position,
                        cache_hit: false,
                    });
                }
                Err(error)
                    if [
                        "cancelled",
                        "source_changed",
                        "tool_start_failed",
                        "io_error",
                    ]
                    .contains(&error.code) =>
                {
                    return Err(error);
                }
                _ => {}
            }
        }
        Err(unconfirmed())
    }
}

fn offset_position(window: &Window, time: &str, offset: i32) -> Result<usize> {
    let position = window.position(time)?;
    position
        .checked_add_signed(offset as isize)
        .filter(|position| *position < window.index.frames().len())
        .ok_or_else(unconfirmed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{DurationSource, TimestampSource};

    #[test]
    fn a_truncated_tail_does_not_reach_the_declared_video_end() {
        let base = TimeBase {
            numerator: 1,
            denominator: 1000,
        };
        let mut frame = Frame {
            number: 9,
            pts: Some(8458),
            dts: None,
            presentation_tick: Some(8458),
            duration_tick: Some(42),
            timestamp_source: TimestampSource::PresentationTimestamp,
            duration_source: DurationSource::DecodedFrame,
            keyframe_candidate: None,
            picture_type: None,
            width: None,
            height: None,
            pixel_format: None,
        };
        let end = 16_000_000_000;
        assert!(!reaches_video_end(&frame, base, end));
        frame.presentation_tick = Some(15_958);
        assert!(reaches_video_end(&frame, base, end));
        frame.duration_tick = None;
        assert!(!reaches_video_end(&frame, base, end));
    }
}
