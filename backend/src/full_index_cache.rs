// SPDX-License-Identifier: GPL-3.0-or-later

use crate::index::{MAX_INDEX_FRAMES, shared_label};
use crate::index_cache::{FULL_RECORD_BYTES, IndexCache, cache_key, touch};
use crate::process::fingerprint;
use crate::source::guard_source_read;
use crate::{
    CONTRACT_VERSION, Cancellation, DurationSource, Frame, MediaSource, Result, TimestampSource,
    Tools,
};
use serde::de::{Error as _, IgnoredAny, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fmt;
use std::fs::File;
use std::io::{self, Seek, Write};

// Bump the record version when the frame scan or its persisted fields change.
const MAGIC: &[u8; 8] = b"FCIDX\x01\r\n";
const HEADER_BYTES: usize = MAGIC.len() + 32 + 64 + 4;

pub(crate) struct FullIndexCache<'a> {
    cache: &'a IndexCache,
    source: &'a MediaSource,
    key: String,
    guard: File,
    source_sha: Option<String>,
}

impl<'a> FullIndexCache<'a> {
    pub(crate) fn new(
        cache: &'a IndexCache,
        source: &'a MediaSource,
        stream: u32,
    ) -> Result<Option<Self>> {
        let video = Tools::video_stream(source, stream)?;
        let Some(guard) = guard_source_read(&source.identity.path) else {
            return Ok(None);
        };
        source.identity.recheck_metadata()?;
        let key = cache_key((
            MAGIC,
            CONTRACT_VERSION,
            Tools::index_tool_signature(video),
            &source.identity,
            stream,
            video.time_base,
        ))?;
        Ok(Some(Self {
            cache,
            source,
            key,
            guard,
            source_sha: None,
        }))
    }

    fn source_hash(&mut self, cancel: &Cancellation) -> Result<Option<&str>> {
        if self.source_sha.is_none() {
            // The same guarded handle covers fingerprinting and any full scan.
            let hash = self
                .guard
                .rewind()
                .ok()
                .and_then(|()| fingerprint(&mut self.guard, Some(cancel)).ok());
            cancel.check()?;
            self.source.identity.recheck_metadata()?;
            self.source_sha = hash
                .filter(|hash| hash.bytes == self.source.identity.byte_length)
                .map(|hash| hash.sha256);
        }
        Ok(self.source_sha.as_deref())
    }

    pub(crate) fn load(&mut self, cancel: &Cancellation) -> Result<Option<Vec<Frame>>> {
        cancel.check()?;
        let Some((file, raw)) = self.cache.read_full(&self.key) else {
            return Ok(None);
        };
        let Some((expected_sha, count, payload)) = checked_record(&self.key, &raw) else {
            return Ok(None);
        };
        if self.source_hash(cancel)?.map(str::as_bytes) != Some(expected_sha) {
            return Ok(None);
        }
        let frames = decode_frames(payload, count, cancel)?;
        if frames.is_some() {
            touch(&file);
        }
        Ok(frames)
    }

    pub(crate) fn save(
        &mut self,
        frames: impl FnOnce() -> Option<(u32, Vec<u8>)>,
        cancel: &Cancellation,
    ) -> Result<()> {
        cancel.check()?;
        let Some((count, payload)) = frames() else {
            return Ok(());
        };
        let Some(sha) = self.source_hash(cancel)?.map(str::to_owned) else {
            return Ok(());
        };
        cancel.check()?;
        let count = count.to_le_bytes();
        let checksum = record_checksum(&self.key, sha.as_bytes(), &count, &payload);
        let _ = self.cache.store_full(
            &self.key,
            &[MAGIC, &checksum, sha.as_bytes(), &count, &payload],
            cancel,
        );
        cancel.check()
    }
}

fn record_checksum(key: &str, source_sha: &[u8], count: &[u8], payload: &[u8]) -> [u8; 32] {
    let mut hash = Sha256::new();
    hash.update(key.as_bytes());
    hash.update(source_sha);
    hash.update(count);
    hash.update(payload);
    hash.finalize().into()
}

fn checked_record<'a>(key: &str, raw: &'a [u8]) -> Option<(&'a [u8], usize, &'a [u8])> {
    let (header, payload) = raw.split_at_checked(HEADER_BYTES)?;
    let header = header.strip_prefix(MAGIC)?;
    let (checksum, body) = header.split_at(32);
    let (source_sha, count) = body.split_at(64);
    let total = u32::from_le_bytes(count.try_into().ok()?) as usize;
    if !(1..=MAX_INDEX_FRAMES).contains(&total)
        || checksum != record_checksum(key, source_sha, count, payload)
    {
        return None;
    }
    Some((source_sha, total, payload))
}

#[derive(Deserialize, Serialize)]
struct FrameRow<'a>(
    Option<i64>,
    Option<i64>,
    Option<i64>,
    Option<i64>,
    TimestampSource,
    DurationSource,
    Option<bool>,
    #[serde(borrow)] Option<&'a str>,
    Option<u32>,
    Option<u32>,
    #[serde(borrow)] Option<&'a str>,
);

impl<'a> From<&'a Frame> for FrameRow<'a> {
    fn from(frame: &'a Frame) -> Self {
        Self(
            frame.pts,
            frame.dts,
            frame.presentation_tick,
            frame.duration_tick,
            frame.timestamp_source,
            frame.duration_source,
            frame.keyframe_candidate,
            frame.picture_type.as_deref(),
            frame.width,
            frame.height,
            frame.pixel_format.as_deref(),
        )
    }
}

fn decode_frames(
    payload: &[u8],
    count: usize,
    cancel: &Cancellation,
) -> Result<Option<Vec<Frame>>> {
    let mut json = serde_json::Deserializer::from_slice(payload);
    let result = json.deserialize_seq(FrameRows { count, cancel });
    cancel.check()?;
    Ok(result.ok().filter(|_| json.end().is_ok()))
}

struct FrameRows<'a> {
    count: usize,
    cancel: &'a Cancellation,
}

impl<'de> Visitor<'de> for FrameRows<'_> {
    type Value = Vec<Frame>;

    fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "an index with {} frame records", self.count)
    }

    fn visit_seq<A: SeqAccess<'de>>(
        self,
        mut rows: A,
    ) -> std::result::Result<Self::Value, A::Error> {
        let mut pool = HashSet::new();
        let mut frames = Vec::with_capacity(self.count);
        for index in 0..self.count {
            if index % 1024 == 0 && self.cancel.check().is_err() {
                return Err(A::Error::custom("index restore cancelled"));
            }
            let FrameRow(
                pts,
                dts,
                presentation_tick,
                duration_tick,
                timestamp_source,
                duration_source,
                keyframe_candidate,
                picture_type,
                width,
                height,
                pixel_format,
            ) = rows
                .next_element()?
                .ok_or_else(|| A::Error::invalid_length(index, &self))?;
            frames.push(Frame {
                number: index + 1,
                pts,
                dts,
                presentation_tick,
                duration_tick,
                timestamp_source,
                duration_source,
                keyframe_candidate,
                picture_type: picture_type.map(|value| shared_label(&mut pool, value)),
                width,
                height,
                pixel_format: pixel_format.map(|value| shared_label(&mut pool, value)),
            });
        }
        if rows.next_element::<IgnoredAny>()?.is_some() {
            return Err(A::Error::invalid_length(self.count + 1, &self));
        }
        Ok(frames)
    }
}

struct Rows<'a>(&'a [Frame]);

impl Serialize for Rows<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.iter().map(FrameRow::from))
    }
}

struct BoundedRecord(Vec<u8>);

impl Write for BoundedRecord {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        if self.0.len().saturating_add(bytes.len()) > FULL_RECORD_BYTES as usize - HEADER_BYTES {
            return Err(io::Error::other(
                "The full frame index exceeds the cache entry limit.",
            ));
        }
        self.0.write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub(crate) fn encode_frames(frames: &[Frame]) -> Option<(u32, Vec<u8>)> {
    let mut data = BoundedRecord(Vec::new());
    serde_json::to_writer(&mut data, &Rows(frames)).ok()?;
    Some((frames.len().try_into().ok()?, data.0))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::index::scan_frames;
    use std::sync::Arc;

    fn record(key: &str, count: u32, payload: &[u8]) -> Vec<u8> {
        let count = count.to_le_bytes();
        let source_sha = [b'f'; 64];
        let digest = record_checksum(key, &source_sha, &count, payload);
        [MAGIC.as_slice(), &digest, &source_sha, &count, payload].concat()
    }

    #[test]
    fn restores_exact_frame_fields_and_shares_labels() {
        let records = b"frame|stream_index=0|pts=-2500|pkt_dts=-3000|duration=1000|key_frame=0|pict_type=B|width=1920|height=1080|pix_fmt=yuv420p10le\nframe|stream_index=0|best_effort_timestamp=1000|pict_type=B|width=1920|height=1080|pix_fmt=yuv420p10le\n";
        let mut frames = Vec::new();
        scan_frames(&mut records.as_slice(), 0, 2, None, |frame| {
            frames.push(frame)
        })
        .unwrap();
        let expected = serde_json::to_value(&frames).unwrap();
        let (count, payload) = encode_frames(&frames).unwrap();
        let saved = record("known", count, &payload);
        let (_, total, bytes) = checked_record("known", &saved).unwrap();
        let restored = decode_frames(bytes, total, &Cancellation::default())
            .unwrap()
            .unwrap();
        assert_eq!(serde_json::to_value(&restored).unwrap(), expected);
        assert!(Arc::ptr_eq(
            restored[0].pixel_format.as_ref().unwrap(),
            restored[1].pixel_format.as_ref().unwrap()
        ));
        let cancel = Cancellation::default();
        assert!(decode_frames(bytes, total - 1, &cancel).unwrap().is_none());
        let mut trailing = bytes.to_vec();
        trailing.extend_from_slice(b"[]");
        assert!(decode_frames(&trailing, total, &cancel).unwrap().is_none());
        cancel.cancel();
        assert_eq!(
            decode_frames(bytes, total, &cancel).unwrap_err().code,
            "cancelled"
        );
    }

    #[test]
    fn rejects_different_keys_versions_and_incomplete_or_corrupt_payloads() {
        let valid = record("tool/stream/schema one", 1, b"[]");
        let (_, count, payload) = checked_record("tool/stream/schema one", &valid).unwrap();
        assert!(
            decode_frames(payload, count, &Cancellation::default())
                .unwrap()
                .is_none()
        );
        assert!(checked_record("tool/stream/schema two", &valid).is_none());
        assert!(checked_record("tool/stream/schema one", &valid[..valid.len() - 1]).is_none());
        let mut outdated = valid;
        outdated[5] = 0;
        assert!(checked_record("tool/stream/schema one", &outdated).is_none());
    }
}
