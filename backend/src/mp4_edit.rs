// SPDX-License-Identifier: GPL-3.0-or-later

use crate::{Failure, Result};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};

pub(crate) struct Timeline {
    pub(crate) scale: u32,
    pub(crate) delay: u64,
    pub(crate) end: Option<u64>,
}

#[derive(Clone, Copy)]
struct Atom {
    name: [u8; 4],
    body: u64,
    end: u64,
}

pub(crate) fn unsupported() -> Failure {
    Failure::new(
        "clip_audio_edit_unsupported",
        "The AAC edit list, offset, priming, or end padding cannot be preserved for this range.",
    )
}

pub(crate) fn audio_timeline(file: &mut File, track: u32) -> Result<Timeline> {
    let length = file.metadata()?.len();
    let file_boxes = children(file, 0, length)?;
    let moov = one(&file_boxes, b"moov")?.ok_or_else(unsupported)?;
    let boxes = children(file, moov.body, moov.end)?;
    let movie = one(&boxes, b"mvhd")?.ok_or_else(unsupported)?;
    let scale = full_header_field(file, movie, 12, 20)?;
    if scale == 0 {
        return Err(unsupported());
    }
    let mut timeline = None;
    for candidate in boxes.into_iter().filter(|atom| atom.name == *b"trak") {
        let nodes = children(file, candidate.body, candidate.end)?;
        let header = one(&nodes, b"tkhd")?.ok_or_else(unsupported)?;
        if full_header_field(file, header, 12, 20)? != track {
            continue;
        }
        if timeline.is_some() {
            return Err(unsupported());
        }
        let (delay, end) = if let Some(edits) = one(&nodes, b"edts")? {
            let nodes = children(file, edits.body, edits.end)?;
            let list = one(&nodes, b"elst")?.ok_or_else(unsupported)?;
            let length = usize::try_from(list.end - list.body).map_err(|_| unsupported())?;
            if !(8..=48).contains(&length) {
                return Err(unsupported());
            }
            let mut data = [0; 48];
            file.seek(SeekFrom::Start(list.body))?;
            file.read_exact(&mut data[..length])?;
            let (delay, end) = read_edits(&data[..length])?;
            (delay, Some(end))
        } else {
            (0, None)
        };
        timeline = Some(Timeline { scale, delay, end });
    }
    timeline.ok_or_else(unsupported)
}

fn children(file: &mut File, mut offset: u64, end: u64) -> Result<Vec<Atom>> {
    let mut atoms = Vec::new();
    while offset < end {
        if end - offset < 8 || atoms.len() == 4096 {
            return Err(unsupported());
        }
        file.seek(SeekFrom::Start(offset))?;
        let mut header = [0; 8];
        file.read_exact(&mut header)?;
        let small = u32::from_be_bytes(header[..4].try_into().unwrap());
        let (size, header_size) = match small {
            0 => (end - offset, 8),
            1 if end - offset >= 16 => {
                let mut long = [0; 8];
                file.read_exact(&mut long)?;
                (u64::from_be_bytes(long), 16)
            }
            1 => return Err(unsupported()),
            value => (u64::from(value), 8),
        };
        if size < header_size || size > end - offset {
            return Err(unsupported());
        }
        atoms.push(Atom {
            name: header[4..].try_into().unwrap(),
            body: offset + header_size,
            end: offset + size,
        });
        offset += size;
    }
    Ok(atoms)
}

fn one(atoms: &[Atom], name: &[u8; 4]) -> Result<Option<Atom>> {
    let mut found = atoms.iter().copied().filter(|atom| &atom.name == name);
    let atom = found.next();
    if found.next().is_some() {
        return Err(unsupported());
    }
    Ok(atom)
}

fn full_header_field(file: &mut File, atom: Atom, v0: u64, v1: u64) -> Result<u32> {
    if atom.body == atom.end {
        return Err(unsupported());
    }
    file.seek(SeekFrom::Start(atom.body))?;
    let mut version = [0];
    file.read_exact(&mut version)?;
    let offset = match version[0] {
        0 => v0,
        1 => v1,
        _ => return Err(unsupported()),
    };
    if atom.end - atom.body < offset + 4 {
        return Err(unsupported());
    }
    let mut value = [0; 4];
    file.seek(SeekFrom::Start(atom.body + offset))?;
    file.read_exact(&mut value)?;
    Ok(u32::from_be_bytes(value))
}

fn read_edits(data: &[u8]) -> Result<(u64, u64)> {
    let width = match data.get(..4) {
        Some([0, 0, 0, 0]) => 4,
        Some([1, 0, 0, 0]) => 8,
        _ => return Err(unsupported()),
    };
    let count = match data.get(4..8) {
        Some([0, 0, 0, 1]) => 1,
        Some([0, 0, 0, 2]) => 2,
        _ => return Err(unsupported()),
    };
    let row = width * 2 + 4;
    if data.len() != 8 + row * count {
        return Err(unsupported());
    }
    let mut delay = 0u64;
    for (index, entry) in data[8..].chunks_exact(row).enumerate() {
        let duration = if width == 4 {
            u64::from(u32::from_be_bytes(entry[..4].try_into().unwrap()))
        } else {
            u64::from_be_bytes(entry[..8].try_into().unwrap())
        };
        let media_time = &entry[width..width * 2];
        if duration == 0 || entry[width * 2..] != [0, 1, 0, 0] {
            return Err(unsupported());
        }
        if count == 2 && index == 0 {
            if !media_time.iter().all(|byte| *byte == 0xff) {
                return Err(unsupported());
            }
            delay = duration;
        } else if media_time.iter().all(|byte| *byte == 0) {
            return Ok((delay, delay.checked_add(duration).ok_or_else(unsupported)?));
        } else {
            // A nonzero media start can discard encoder priming. Only a pure
            // delay followed by a linear edit from media time zero is supported.
            return Err(unsupported());
        }
    }
    Err(unsupported())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_plain_delay_but_rejects_trimmed_and_non_linear_edits() {
        let row = [0, 0, 0, 8, 0, 0, 0, 0, 0, 1, 0, 0];
        let mut bytes = vec![
            0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2, 255, 255, 255, 255, 0, 1, 0, 0,
        ];
        bytes.extend(row);
        assert_eq!(read_edits(&bytes).unwrap(), (2, 10));
        bytes[27] = 1;
        assert!(read_edits(&bytes).is_err());
        bytes[27] = 0;
        bytes[30] = 1;
        assert!(read_edits(&bytes).is_err());
        assert!(read_edits(&bytes[..30]).is_err());
    }
}
