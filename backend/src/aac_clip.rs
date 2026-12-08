// SPDX-License-Identifier: GPL-3.0-or-later

use crate::media::{args, decoder_args, display_micros};
use crate::{Cancellation, CommandRecord, Failure, Result, Tools, mp4_edit};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::File;
use std::path::Path;

const SAMPLES_PER_PACKET: i64 = 1024;

pub(crate) struct VideoClock {
    pub(crate) start: i64,
    pub(crate) end: i64,
    pub(crate) scale: u32,
}

#[derive(Serialize)]
pub(crate) struct AudioCopy {
    stream_index: u32,
    sample_rate: u32,
    channels: u8,
    packet_count: usize,
    sample_count: u64,
    source_start_sample: String,
    source_end_sample: String,
}

pub(crate) struct AacClip {
    info: AudioCopy,
    start: i64,
    end: i64,
    details: Value,
    packets: Vec<Packet>,
}

#[derive(Deserialize)]
struct Probe {
    streams: Vec<Value>,
    packets: Vec<Packet>,
}

#[derive(Deserialize)]
struct Packet {
    pts: i64,
    dts: i64,
    duration: i64,
    flags: String,
    data_hash: String,
    #[serde(default)]
    side_data_list: Vec<Value>,
}

#[derive(PartialEq, Eq)]
struct SampleHash {
    pts: i64,
    bytes: u32,
    hash: String,
}

fn unsafe_boundary() -> Failure {
    Failure::new(
        "clip_audio_boundary_unsafe",
        "Both video boundaries must match complete AAC packet boundaries with continuous sound.",
    )
}

fn verify_failed() -> Failure {
    Failure::new(
        "clip_audio_verification_failed",
        "The exported AAC track differs in packets, timing, or configuration.",
    )
}

pub(crate) fn unsupported_codec() -> Failure {
    Failure::new(
        "clip_audio_codec_unsupported",
        "Only 48 kHz mono or stereo AAC-LC is supported for audio stream copy.",
    )
}

impl VideoClock {
    fn samples(&self, video_tick: i64, rate: u32) -> Result<i64> {
        let units = i128::from(video_tick) * i128::from(rate);
        let scale = i128::from(self.scale);
        if units % scale != 0 {
            return Err(unsafe_boundary());
        }
        i64::try_from(units / scale).map_err(|_| unsafe_boundary())
    }
}

impl AacClip {
    pub(crate) fn prepare(
        tools: &Tools,
        path: &Path,
        index: u32,
        stream: &Value,
        clock: VideoClock,
        cancel: &Cancellation,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<Self> {
        let (rate, channels) = codec(stream)?;
        let start = clock.samples(clock.start, rate)?;
        let end = clock.samples(clock.end, rate)?;
        let total = end
            .checked_sub(start)
            .filter(|&n| n > 0)
            .ok_or_else(unsafe_boundary)?;
        if total % SAMPLES_PER_PACKET != 0 {
            return Err(unsafe_boundary());
        }
        let count = (total / SAMPLES_PER_PACKET) as usize;
        let timeline = timeline(path, stream)?;
        let mut sample = probe(
            tools,
            path,
            index,
            Some(&display_micros(micros(start, rate)?)),
            count,
            cancel,
            commands,
        )?;
        let info = only_stream(&mut sample)?;
        check_timeline(&timeline, &info, rate, start, end, false)?;
        check_decoder_state(&info)?;
        let packets = sample
            .packets
            .into_iter()
            .skip_while(|packet| packet.pts < start)
            .take_while(|packet| packet.pts < end)
            .collect::<Vec<_>>();
        check_packets(&packets, start, count)?;
        Ok(Self {
            info: AudioCopy {
                stream_index: index,
                sample_rate: rate,
                channels,
                packet_count: count,
                sample_count: total as u64,
                source_start_sample: start.to_string(),
                source_end_sample: end.to_string(),
            },
            start,
            end,
            details: comparison(info),
            packets,
        })
    }

    pub(crate) fn index(&self) -> u32 {
        self.info.stream_index
    }

    pub(crate) fn rate(&self) -> u32 {
        self.info.sample_rate
    }

    pub(crate) fn info(&self) -> &AudioCopy {
        &self.info
    }

    pub(crate) fn verify(
        &self,
        tools: &Tools,
        original: &Path,
        output: &Path,
        cancel: &Cancellation,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<()> {
        let count = self.info.packet_count;
        let rate = self.rate();
        let mut sample = probe(tools, output, 1, None, count, cancel, commands)?;
        let info = only_stream(&mut sample)?;
        check_timeline(
            &timeline(output, &info)?,
            &info,
            rate,
            0,
            self.end - self.start,
            true,
        )?;
        check_decoder_state(&info)?;
        if comparison(info) != self.details {
            return Err(verify_failed());
        }
        check_packets(&sample.packets, 0, count)?;
        if self
            .packets
            .iter()
            .zip(&sample.packets)
            .any(|(source, output)| {
                source.pts.checked_sub(self.start) != Some(output.pts)
                    || source.dts.checked_sub(self.start) != Some(output.dts)
                    || source.flags != output.flags
                    || source.data_hash != output.data_hash
            })
        {
            return Err(verify_failed());
        }
        let source = self.decoded(tools, original, self.index(), true, cancel, commands)?;
        let output = self.decoded(tools, output, 1, false, cancel, commands)?;
        if source != output {
            return Err(Failure::new(
                "clip_audio_history_mismatch",
                "Decoding the cut changes AAC samples. The original audio requires decoder history at this splice.",
            ));
        }
        Ok(())
    }

    fn decoded(
        &self,
        tools: &Tools,
        path: &Path,
        index: u32,
        reference: bool,
        cancel: &Cancellation,
        commands: &mut Vec<CommandRecord>,
    ) -> Result<Vec<SampleHash>> {
        let rate = self.rate();
        let base = format!("1/{rate}");
        let mut arguments = decoder_args(1);
        arguments.extend(args(&[
            "-nostdin",
            "-xerror",
            "-err_detect",
            "explode",
            "-copyts",
            "-vn",
            "-sn",
            "-dn",
        ]));
        // A seek would reset AAC decoder state. Decode the selected source
        // track from its start, stopping after the last requested sample.
        arguments.extend(args(&["-i"]));
        arguments.push(path.as_os_str().to_owned());
        let filter = if reference {
            format!(
                "asettb={base},atrim=start_pts={}:end_pts={}",
                self.start, self.end
            )
        } else {
            format!("asettb={base}")
        };
        arguments.extend(args(&[
            "-map",
            &format!("0:{index}"),
            "-af",
            &filter,
            "-enc_time_base",
            &base,
            "-frames:a",
            &(self.info.packet_count + usize::from(!reference)).to_string(),
            "-c:a",
            "pcm_f32le",
            "-f",
            "framehash",
            "-hash",
            "sha256",
            "pipe:1",
        ]));
        let text = tools.clip_command(false, &arguments, cancel, commands)?;
        let start = if reference { self.start } else { 0 };
        let bytes = 4 * u32::from(self.info.channels) * SAMPLES_PER_PACKET as u32;
        let hashes = read_hashes(&text, start, bytes)?;
        if hashes.len() != self.info.packet_count {
            return Err(verify_failed());
        }
        Ok(hashes)
    }
}

fn codec(stream: &Value) -> Result<(u32, u8)> {
    let channels = match (
        stream["channels"].as_u64(),
        stream["channel_layout"].as_str(),
    ) {
        (Some(1), Some("mono")) => 1,
        (Some(2), Some("stereo")) => 2,
        _ => return Err(unsupported_codec()),
    };
    if stream["codec_name"] != "aac"
        || stream["codec_tag_string"] != "mp4a"
        || stream["profile"] != "LC"
        || stream["time_base"] != "1/48000"
        || stream["sample_rate"] != "48000"
    {
        return Err(unsupported_codec());
    }
    Ok((48_000, channels))
}

fn check_packets(packets: &[Packet], start: i64, count: usize) -> Result<()> {
    if packets.len() != count {
        return Err(unsafe_boundary());
    }
    for (ordinal, packet) in packets.iter().enumerate() {
        if packet.flags.contains(['D', 'C']) || !packet.side_data_list.is_empty() {
            return Err(mp4_edit::unsupported());
        }
        if packet.pts != start + ordinal as i64 * SAMPLES_PER_PACKET
            || packet.dts != packet.pts
            || packet.duration != SAMPLES_PER_PACKET
        {
            return Err(unsafe_boundary());
        }
    }
    Ok(())
}

fn check_decoder_state(stream: &Value) -> Result<()> {
    if ["initial_padding", "trailing_padding"]
        .iter()
        .any(|key| stream[key].as_u64().is_some_and(|value| value != 0))
        || stream["seek_preroll"]
            .as_i64()
            .is_some_and(|value| value != 0 && value != SAMPLES_PER_PACKET)
    {
        return Err(mp4_edit::unsupported());
    }
    // One AAC frame of roll recovery is handled by the source decode and
    // the independent comparison of the staged clip, including its first frame.
    Ok(())
}

fn comparison(mut stream: Value) -> Value {
    if let Some(fields) = stream.as_object_mut() {
        for key in ["index", "id", "start_pts"] {
            fields.remove(key);
        }
    }
    stream
}

fn only_stream(probe: &mut Probe) -> Result<Value> {
    if probe.streams.len() != 1 {
        return Err(verify_failed());
    }
    Ok(probe.streams.pop().unwrap())
}

fn timeline(path: &Path, stream: &Value) -> Result<mp4_edit::Timeline> {
    let id = stream["id"]
        .as_str()
        .and_then(|s| s.strip_prefix("0x"))
        .and_then(|text| u32::from_str_radix(text, 16).ok())
        .ok_or_else(mp4_edit::unsupported)?;
    mp4_edit::audio_timeline(&mut File::open(path)?, id)
}

fn check_timeline(
    timeline: &mp4_edit::Timeline,
    stream: &Value,
    rate: u32,
    start: i64,
    end: i64,
    output: bool,
) -> Result<()> {
    let delay = i128::from(timeline.delay) * i128::from(rate);
    let scale = i128::from(timeline.scale);
    if delay % scale != 0
        || stream["start_pts"].as_i64().map(i128::from) != Some(delay / scale)
        || (output && delay != 0)
    {
        return Err(mp4_edit::unsupported());
    }
    if i128::from(start) * scale < delay {
        return Err(unsafe_boundary());
    }
    if let Some(limit) = timeline.end {
        let extent = i128::from(limit) * i128::from(rate);
        let expected = i128::from(end) * scale;
        if extent < expected || (output && extent != expected) {
            return Err(mp4_edit::unsupported());
        }
    }
    Ok(())
}

fn micros(sample: i64, rate: u32) -> Result<i64> {
    let scaled = (i128::from(sample) * 1_000_000 + i128::from(rate / 2)) / i128::from(rate);
    i64::try_from(scaled).map_err(|_| unsafe_boundary())
}

fn probe(
    tools: &Tools,
    path: &Path,
    stream: u32,
    seek: Option<&str>,
    count: usize,
    cancel: &Cancellation,
    commands: &mut Vec<CommandRecord>,
) -> Result<Probe> {
    let mut arguments = decoder_args(1);
    let interval = format!("{}%+#{}", seek.unwrap_or(""), count + 2);
    arguments.extend(args(&[
        "-select_streams", &stream.to_string(), "-read_intervals", &interval, "-show_streams",
        "-show_packets", "-show_data_hash", "sha256", "-show_entries", concat!(
            "stream=index,id,codec_name,profile,codec_tag_string,time_base,start_pts,sample_rate,channels,channel_layout,",
            "initial_padding,trailing_padding,seek_preroll,extradata_hash:stream_side_data:",
            "packet=pts,dts,duration,flags,data_hash:packet_side_data"
        ), "-of", "json", "-i",
    ]));
    arguments.push(path.as_os_str().to_owned());
    let text = tools.clip_command(true, &arguments, cancel, commands)?;
    serde_json::from_str(&text).map_err(|_| verify_failed())
}

fn read_hashes(text: &str, start: i64, expected_bytes: u32) -> Result<Vec<SampleHash>> {
    text.lines()
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .enumerate()
        .map(|(number, line)| {
            let columns: Vec<_> = line.split(',').map(str::trim).collect();
            let [_, dts, pts, duration, bytes, hash] = columns.as_slice() else {
                return Err(verify_failed());
            };
            let expected = number as i64 * SAMPLES_PER_PACKET;
            if pts
                .parse::<i64>()
                .ok()
                .and_then(|pts| pts.checked_sub(start))
                != Some(expected)
                || dts != pts
                || duration.parse::<i64>() != Ok(SAMPLES_PER_PACKET)
                || bytes.parse::<u32>() != Ok(expected_bytes)
            {
                return Err(verify_failed());
            }
            Ok(SampleHash {
                pts: expected,
                bytes: expected_bytes,
                hash: (*hash).to_owned(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_ticks_must_convert_to_an_exact_audio_sample() {
        let video = VideoClock {
            start: 0,
            end: 0,
            scale: 90_000,
        };
        assert_eq!(video.samples(90_000, 48_000).unwrap(), 48_000);
        assert!(video.samples(1, 48_000).is_err());
        assert_eq!(video.samples(15, 48_000).unwrap(), 8);
    }

    #[test]
    fn audio_packets_must_be_contiguous_and_untrimmed() {
        let packet = |pts, duration, flags: &str| Packet {
            pts,
            dts: pts,
            duration,
            flags: flags.into(),
            data_hash: "SHA256:digest".into(),
            side_data_list: vec![],
        };
        assert!(
            check_packets(
                &[packet(96_000, 1024, "K__"), packet(97_024, 1024, "K__")],
                96_000,
                2
            )
            .is_ok()
        );
        assert!(
            check_packets(
                &[packet(96_000, 1024, "K__"), packet(97_025, 1024, "K__")],
                96_000,
                2
            )
            .is_err()
        );
        assert!(check_packets(&[packet(96_000, 1000, "K__")], 96_000, 1).is_err());
        assert!(check_packets(&[packet(96_000, 1024, "KD_")], 96_000, 1).is_err());
    }
}
