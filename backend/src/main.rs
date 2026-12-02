// SPDX-License-Identifier: GPL-3.0-or-later

use frame_clipper_prototype::{
    Cancellation, Failure, FrameIndex, PreviewQuality, Tools, run_desktop,
};
use serde::Serialize;
use std::env;
use std::ffi::{OsStr, OsString};
use std::io::{self, Write};
use std::path::Path;
use std::process::ExitCode;

const USAGE: &str = "Usage:
  frame-clipper-prototype capabilities TOOL_DIR
  frame-clipper-prototype probe TOOL_DIR MEDIA
  frame-clipper-prototype index TOOL_DIR MEDIA STREAM
  frame-clipper-prototype locate TOOL_DIR MEDIA STREAM TARGET
  frame-clipper-prototype range TOOL_DIR MEDIA STREAM START END
  frame-clipper-prototype hash TOOL_DIR MEDIA STREAM TARGET
  frame-clipper-prototype preview-png TOOL_DIR MEDIA STREAM TARGET fit|original

STREAM is the numeric stream index reported by probe.
Use f:1200 for a frame number or t:00:00:40.500 for a relative time.";

type CliResult<T> = Result<T, Box<dyn std::error::Error>>;

fn main() -> ExitCode {
    match execute() {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            if let Some(failure) = error.downcast_ref::<Failure>() {
                let _ = serde_json::to_writer_pretty(io::stderr().lock(), failure);
                eprintln!();
            } else {
                eprintln!("{error}");
            }
            ExitCode::FAILURE
        }
    }
}

fn execute() -> CliResult<()> {
    let arguments: Vec<OsString> = env::args_os().skip(1).collect();
    match arguments.first().and_then(|value| value.to_str()) {
        None | Some("--help" | "-h") => {
            println!("{USAGE}");
            return Ok(());
        }
        _ => {}
    }
    let [command, tool_dir, rest @ ..] = arguments.as_slice() else {
        return Err(USAGE.into());
    };
    let command = command.to_str().ok_or(USAGE)?;
    if command == "desktop-service" && rest.is_empty() {
        return Ok(run_desktop(Path::new(tool_dir))?);
    }
    let cancellation = Cancellation::default();
    let tools = Tools::open(Path::new(tool_dir), &cancellation)?;
    if command == "capabilities" && rest.is_empty() {
        return print_json(&tools.capabilities(&cancellation)?);
    }
    let [path, rest @ ..] = rest else {
        return Err(USAGE.into());
    };
    let source = tools.probe(Path::new(path), &cancellation)?;
    if command == "probe" && rest.is_empty() {
        return print_json(&source);
    }
    let [stream, targets @ ..] = rest else {
        return Err(USAGE.into());
    };
    let stream = stream.to_str().ok_or(USAGE)?.parse::<u32>()?;
    let index = tools.index(&source, stream, &cancellation)?;
    match (command, targets) {
        ("index", []) => print_json(&index),
        ("locate", [target]) => print_json(index.frame(resolve(&index, target, false)?)?),
        ("range", [first, last]) => {
            print_json(&index.range(resolve(&index, first, true)?, resolve(&index, last, true)?)?)
        }
        ("hash", [target]) => print_json(&tools.frame_hash(
            &source,
            &index,
            resolve(&index, target, false)?,
            &cancellation,
        )?),
        ("preview-png", [target, quality]) => {
            let quality = match quality.to_str() {
                Some("fit") => PreviewQuality::Fit,
                Some("original") => PreviewQuality::Original,
                _ => return Err(USAGE.into()),
            };
            let number = resolve(&index, target, false)?;
            let preview = tools.preview_png(&source, &index, number, quality, &cancellation)?;
            io::stdout().lock().write_all(&preview.bytes)?;
            Ok(())
        }
        _ => Err(USAGE.into()),
    }
}

fn resolve(index: &FrameIndex, target: &OsStr, allow_exact_end: bool) -> CliResult<usize> {
    let (kind, value) = target
        .to_str()
        .and_then(|target| target.split_once(':'))
        .ok_or(USAGE)?;
    match kind {
        "f" => Ok(index.frame(value.parse()?)?.number),
        "t" => Ok(index.frame_at_time(value, allow_exact_end)?.number),
        _ => Err(USAGE.into()),
    }
}

fn print_json(value: &impl Serialize) -> CliResult<()> {
    serde_json::to_writer_pretty(io::stdout().lock(), value)?;
    println!();
    Ok(())
}
