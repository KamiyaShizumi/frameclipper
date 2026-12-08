// SPDX-License-Identifier: GPL-3.0-or-later

use crate::full_index_cache::{FullIndexCache, encode_frames};
use crate::index_cache::IndexCache;
use crate::{Cancellation, Failure, Frame, FrameIndex, MediaSource, Result, Tools};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

#[derive(Default)]
pub(crate) struct ScanState {
    pub(crate) frames: Vec<Frame>,
    pub(crate) ready: Option<FrameIndex>,
    pub(crate) percent: Option<u8>,
    pub(crate) stopped: bool,
    failure: Option<&'static str>,
    stable_format_through: usize,
}

impl ScanState {
    pub(crate) fn check(&self) -> Result<()> {
        match self.failure {
            Some(code) => Err(Failure::new(code, "The video index could not be built.")),
            None => Ok(()),
        }
    }

    pub(crate) fn frame(&self, number: usize) -> Result<Frame> {
        self.check()?;
        let ready = self.ready.as_ref();
        if let Some(index) = ready {
            return Ok(index.frame_for_decode(number)?.clone());
        }
        let frame = number
            .checked_sub(1)
            .and_then(|position| self.frames.get(position))
            .ok_or_else(|| {
                Failure::new(
                    "index_incomplete",
                    "The requested frame has not been indexed.",
                )
            })?;
        if number > self.stable_format_through {
            return Err(Failure::new(
                "frame_format_changed",
                "The frame format changed before the target frame.",
            ));
        }
        Ok(frame.clone())
    }

    fn append(&mut self, frame: Frame, percent: Option<u8>) {
        if self.stable_format_through == self.frames.len()
            && self.frames.first().is_none_or(|first| {
                (first.width, first.height, &first.pixel_format)
                    == (frame.width, frame.height, &frame.pixel_format)
            })
        {
            self.stable_format_through += 1;
        }
        self.frames.push(frame);
        self.percent = percent;
    }
}

pub(crate) struct ProgressiveIndex {
    pub(crate) stream: u32,
    pub(crate) state: Arc<Mutex<ScanState>>,
    cancellation: Arc<Cancellation>,
    worker: Option<JoinHandle<()>>,
}

impl ProgressiveIndex {
    pub(crate) fn start(
        tools: Tools,
        source: Arc<MediaSource>,
        stream: u32,
        cache: IndexCache,
    ) -> Result<Self> {
        Tools::video_stream(&source, stream)?;
        let state = Arc::new(Mutex::new(ScanState::default()));
        let cancellation = Arc::new(Cancellation::default());
        let worker_state = Arc::clone(&state);
        let token = Arc::clone(&cancellation);
        let worker = thread::Builder::new()
            .name("frame-index".into())
            .spawn(move || {
                let result = full_index(
                    &tools,
                    &source,
                    stream,
                    &cache,
                    &token,
                    &worker_state,
                    |_, _| {},
                );
                let mut state = worker_state.lock().unwrap();
                match result {
                    Ok(index) => state.ready = Some(index),
                    Err(error) if error.code == "cancelled" => state.stopped = true,
                    Err(error) => state.failure = Some(error.code),
                }
            })?;
        Ok(Self {
            stream,
            state,
            cancellation,
            worker: Some(worker),
        })
    }

    pub(crate) fn stop(&self) {
        self.cancellation.cancel();
    }

    pub(crate) fn stop_requested(&self) -> bool {
        self.cancellation.check().is_err()
    }
}

pub(crate) fn full_index(
    tools: &Tools,
    source: &MediaSource,
    stream: u32,
    cache: &IndexCache,
    cancel: &Cancellation,
    state: &Mutex<ScanState>,
    mut progress: impl FnMut(usize, Option<u8>) + Send,
) -> Result<FrameIndex> {
    let mut cached = FullIndexCache::new(cache, source, stream)?;
    if let Some(entry) = cached.as_mut()
        && let Some(frames) = entry.load(cancel)?
    {
        return Tools::finish_index(source, stream, frames, true);
    }
    let complete = tools.scan_index(source, stream, cancel, true, |frame, percent| {
        let number = frame.number;
        state.lock().unwrap().append(frame, percent);
        progress(number, percent);
    })?;
    if complete && let Some(entry) = cached.as_mut() {
        entry.save(|| encode_frames(&state.lock().unwrap().frames), cancel)?;
    }
    cancel.check()?;
    let frames = std::mem::take(&mut state.lock().unwrap().frames);
    Tools::finish_index(source, stream, frames, complete)
}

impl Drop for ProgressiveIndex {
    fn drop(&mut self) {
        self.stop();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
