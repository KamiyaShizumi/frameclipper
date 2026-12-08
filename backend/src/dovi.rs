// SPDX-License-Identifier: GPL-3.0-or-later

use crate::hdr_png::dolby_config;
use crate::{Failure, Result};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub(crate) fn advertised(stream: &Value) -> bool {
    stream["codec_name"] == "hevc"
        && dolby_config(stream).is_some_and(|record| record["rpu_present_flag"] == 1)
}

pub(crate) fn frame_reports_rpu(metadata: &Value) -> bool {
    metadata["side_data_list"]
        .as_array()
        .is_some_and(|entries| {
            entries
                .iter()
                .any(|entry| entry["side_data_type"] == "Dolby Vision RPU Data")
        })
}

pub(crate) fn unconfirmed() -> Failure {
    Failure::new(
        "dovi_rpu_unconfirmed",
        "A unique Dolby Vision RPU could not be matched to the selected decoded frame.",
    )
}

pub(crate) fn length_size(stream: &Value) -> Result<usize> {
    // hvcC byte 21 contains lengthSizeMinusOne. The FFprobe dump has two
    // hexadecimal octets per word and separates the ASCII column by two spaces.
    let size = stream["extradata_size"]
        .as_u64()
        .filter(|size| *size >= 23)
        .ok_or_else(unconfirmed)?;
    let mut header = Vec::with_capacity(32);
    for line in stream["extradata"]
        .as_str()
        .ok_or_else(unconfirmed)?
        .lines()
        .filter(|line| !line.is_empty())
        .take(2)
    {
        let (_, data) = line.split_once(": ").ok_or_else(unconfirmed)?;
        let hex = data.split_once("  ").map_or(data, |(hex, _)| hex);
        for word in hex.split_whitespace() {
            let (octets, remainder) = word.as_bytes().as_chunks::<2>();
            for octet in octets {
                let text = std::str::from_utf8(octet).map_err(|_| unconfirmed())?;
                header.push(u8::from_str_radix(text, 16).map_err(|_| unconfirmed())?);
            }
            if !remainder.is_empty() {
                return Err(unconfirmed());
            }
        }
    }
    if header.len() < 23 || header[0] != 1 || header.len() as u64 > size {
        return Err(unconfirmed());
    }
    let length = usize::from(header[21] & 3) + 1;
    if length == 3 {
        return Err(unconfirmed());
    }
    Ok(length)
}

pub(crate) fn from_access_unit(
    mut bytes: &[u8],
    length: usize,
    frame_has_rpu: bool,
) -> Result<Option<Vec<u8>>> {
    let mut base_pictures = 0;
    let mut rpu = None;
    while !bytes.is_empty() {
        let prefix = bytes.get(..length).ok_or_else(unconfirmed)?;
        let size = prefix
            .iter()
            .fold(0_usize, |size, byte| (size << 8) | usize::from(*byte));
        bytes = &bytes[length..];
        let nal = bytes
            .get(..size)
            .filter(|nal| nal.len() >= 3)
            .ok_or_else(unconfirmed)?;
        bytes = &bytes[size..];
        let kind = (nal[0] >> 1) & 0x3f;
        let layer = ((nal[0] & 1) << 5) | (nal[1] >> 3);
        if nal[0] & 0x80 != 0 || nal[1] & 7 == 0 {
            return Err(unconfirmed());
        }
        if kind < 32 && layer == 0 && nal[2] & 0x80 != 0 {
            base_pictures += 1;
        }
        if kind == 62 {
            if layer != 0 || nal[2] != 0x19 || rpu.is_some() || nal.len() > 64 * 1024 {
                return Err(unconfirmed());
            }
            // Preserve the entire EBSP and NAL header, including terminal zeroes.
            // Only the transport framing changes from a length to a start code.
            let mut data = vec![0, 0, 0, 1];
            data.extend_from_slice(nal);
            rpu = Some(data);
        }
    }
    if base_pictures != 1 || frame_has_rpu != rpu.is_some() {
        return Err(unconfirmed());
    }
    Ok(rpu)
}

pub(crate) fn record(stream: &Value, packet: &Value, rpu: Option<&[u8]>) -> Value {
    let config = dolby_config(stream);
    json!({
        "status": if rpu.is_some() { "archived" } else { "not_present_on_frame" },
        "encoding": rpu.map(|_| "hevc_annex_b_type_62_nal"),
        "sha256": rpu.map(|bytes| format!("{:x}", Sha256::digest(bytes))),
        "byte_length": rpu.map(<[u8]>::len),
        "packet_pts": packet["pts"].as_i64().map(|value| value.to_string()),
        "packet_dts": packet["dts"].as_i64().map(|value| value.to_string()),
        "source_profile": config.and_then(|value| value["dv_profile"].as_u64()),
        "source_level": config.and_then(|value| value["dv_level"].as_u64()),
        "base_layer_compatibility_id": config.and_then(|value| value["dv_bl_signal_compatibility_id"].as_u64()),
        "source_declares_enhancement_layer": config.map(|value| value["el_present_flag"] == 1),
        "enhancement_layer_preserved": false,
        "standalone_playback": false
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn access_unit(units: &[&[u8]]) -> Vec<u8> {
        let mut bytes = Vec::new();
        for unit in units {
            bytes.extend_from_slice(&(unit.len() as u32).to_be_bytes());
            bytes.extend_from_slice(unit);
        }
        bytes
    }

    #[test]
    fn archives_one_original_nal_and_preserves_terminal_zeroes() {
        let coded_picture = [2, 1, 0x80, 0x33];
        let original = [0x7c, 1, 0x19, 0, 0, 3, 0, 0x80, 0];
        let bytes = access_unit(&[&coded_picture, &original]);
        let rpu = from_access_unit(&bytes, 4, true).unwrap().unwrap();
        assert_eq!(rpu, [&[0, 0, 0, 1][..], &original].concat());
        assert!(from_access_unit(&bytes, 4, false).is_err());
        let bytes = access_unit(&[&coded_picture]);
        assert_eq!(from_access_unit(&bytes, 4, false).unwrap(), None);
        assert!(from_access_unit(&bytes, 4, true).is_err());
    }

    #[test]
    fn refuses_truncated_and_ambiguous_access_units() {
        let coded_picture = [2, 1, 0x80, 0x33];
        let original = [0x7c, 1, 0x19, 0, 0, 3, 0, 0x80, 0];
        for units in [
            [&coded_picture[..], &coded_picture, &original],
            [&coded_picture[..], &original, &original],
        ] {
            assert!(from_access_unit(&access_unit(&units), 4, true).is_err());
        }
        let mut bytes = access_unit(&[&coded_picture, &original]);
        bytes.pop();
        assert!(from_access_unit(&bytes, 4, true).is_err());
    }
}
