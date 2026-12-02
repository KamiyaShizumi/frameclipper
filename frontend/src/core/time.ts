// SPDX-License-Identifier: GPL-3.0-or-later

import type { FrameAddress, FrameEntry, FrameRange, IndexPage, TimeBase } from "./contract.ts";

const NS_PER_SECOND = 1_000_000_000n;

export function tickDeltaToNanoseconds(deltaTick: bigint, timeBase: TimeBase): bigint {
  if (timeBase.denominator <= 0 || timeBase.numerator <= 0) return 0n;
  return (deltaTick * BigInt(timeBase.numerator) * NS_PER_SECOND) / BigInt(timeBase.denominator);
}

export function formatNanoseconds(ns: bigint, precision: "ms" | "us"): string {
  const negative = ns < 0n;
  const abs = negative ? -ns : ns;
  const totalSeconds = abs / NS_PER_SECOND;
  const remNs = abs % NS_PER_SECOND;
  const hours = totalSeconds / 3600n;
  const minutes = (totalSeconds % 3600n) / 60n;
  const seconds = totalSeconds % 60n;

  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  const frac =
    precision === "us"
      ? String(remNs / 1_000n).padStart(6, "0")
      : String(remNs / 1_000_000n).padStart(3, "0");

  return `${negative ? "-" : ""}${hh}:${mm}:${ss}.${frac}`;
}

export function formatRelativeTime(
  presentationTick: string | null,
  originTick: string | null,
  timeBase: TimeBase | null,
  precision: "ms" | "us",
): string | null {
  if (presentationTick === null || originTick === null || !timeBase) return null;
  try {
    const delta = BigInt(presentationTick) - BigInt(originTick);
    return formatNanoseconds(tickDeltaToNanoseconds(delta, timeBase), precision);
  } catch {
    return null;
  }
}

export function formatTickRange(
  range: FrameRange,
  originTick: string | null,
  timeBase: TimeBase | null,
  precision: "ms" | "us",
): { start: string | null; end: string | null } {
  if (!originTick || !timeBase) return { start: null, end: null };
  return {
    start: formatRelativeTime(range.start_tick, originTick, timeBase, precision),
    end: formatRelativeTime(range.exclusive_end_tick, originTick, timeBase, precision),
  };
}

export function parseTimeToNanoseconds(text: string): bigint | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 40) return null;
  const match = /^(?:(\d+):([0-5]\d):([0-5]\d)|(\d+))(?:\.(\d{1,9}))?$/.exec(trimmed);
  if (!match) return null;
  const [, hours, minutes, seconds, plain, fraction = ""] = match;
  const whole = plain
    ? BigInt(plain)
    : BigInt(hours) * 3600n + BigInt(minutes) * 60n + BigInt(seconds);
  return whole * NS_PER_SECOND + BigInt(fraction.padEnd(9, "0"));
}

export function resolveTimeInIndex(
  text: string,
  index: IndexPage | null,
  allowTail = false,
): { frame: FrameEntry | null; errorCode?: string } {
  const ns = parseTimeToNanoseconds(text);
  if (ns === null) return { frame: null, errorCode: "invalid_time" };
  if (!index || index.frames.length === 0 || !index.origin_tick || !index.time_base) {
    return { frame: null, errorCode: "index_incomplete" };
  }
  const origin = BigInt(index.origin_tick);
  for (const frame of index.frames) {
    if (frame.presentation_tick === null || frame.duration_tick === null) continue;
    const startNs = tickDeltaToNanoseconds(BigInt(frame.presentation_tick) - origin, index.time_base);
    const endNs = tickDeltaToNanoseconds(
      BigInt(frame.presentation_tick) - origin + BigInt(frame.duration_tick),
      index.time_base,
    );
    if (ns >= startNs && ns < endNs) {
      return { frame };
    }
  }
  if (allowTail && index.status === "complete") {
    const last = index.frames[index.frames.length - 1];
    if (last.presentation_tick !== null && last.duration_tick !== null) {
      const tailNs = tickDeltaToNanoseconds(
        BigInt(last.presentation_tick) - origin + BigInt(last.duration_tick),
        index.time_base,
      );
      if (ns === tailNs) return { frame: last };
    }
  }
  if (index.status === "partial") {
    return { frame: null, errorCode: "index_incomplete" };
  }
  return { frame: null, errorCode: "time_out_of_range" };
}

export function parseFrameNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1) return null;
  return num;
}

export function parseAddressToken(
  raw: string,
  defaultMode: "frame" | "time",
): { address: FrameAddress | null; errorCode?: string } {
  const token = raw.trim();
  if (!token) return { address: null, errorCode: "invalid_target" };
  if (token.startsWith("f:") || token.startsWith("F:")) {
    const num = parseFrameNumber(token.slice(2));
    return num ? { address: { kind: "frame", number: num } } : { address: null, errorCode: "invalid_target" };
  }
  if (token.startsWith("t:") || token.startsWith("T:")) {
    const text = token.slice(2).trim();
    return parseTimeToNanoseconds(text) !== null
      ? { address: { kind: "time", text } }
      : { address: null, errorCode: "invalid_time" };
  }
  if (defaultMode === "frame") {
    const num = parseFrameNumber(token);
    if (num) return { address: { kind: "frame", number: num } };
    if (parseTimeToNanoseconds(token) !== null) return { address: { kind: "time", text: token } };
    return { address: null, errorCode: "invalid_target" };
  }
  if (parseTimeToNanoseconds(token) !== null) {
    return { address: { kind: "time", text: token } };
  }
  return { address: null, errorCode: "invalid_time" };
}

export function parseBatchTargets(
  text: string,
  defaultMode: "frame" | "time",
): { targets: FrameAddress[]; errorCode?: string } {
  const tokens = text
    .split(/[\r\n,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (tokens.length === 0) return { targets: [], errorCode: "targets_required" };
  const targets: FrameAddress[] = [];
  for (const token of tokens) {
    const parsed = parseAddressToken(token, defaultMode);
    if (!parsed.address) return { targets: [], errorCode: parsed.errorCode ?? "invalid_target" };
    targets.push(parsed.address);
  }
  return { targets };
}

export function expandIntervalTargets(
  startText: string,
  endText: string,
  addressMode: "frame" | "time",
  stepText: string,
  index: IndexPage | null,
): { targets: FrameAddress[]; errorCode?: string } {
  const startParsed = parseAddressToken(startText, addressMode);
  const endParsed = parseAddressToken(endText, addressMode);
  if (!startParsed.address) return { targets: [], errorCode: startParsed.errorCode ?? "invalid_target" };
  if (!endParsed.address) return { targets: [], errorCode: endParsed.errorCode ?? "invalid_target" };

  if (addressMode === "frame") {
    if (startParsed.address.kind !== "frame" || endParsed.address.kind !== "frame") {
      return { targets: [], errorCode: "invalid_target" };
    }
    const step = parseFrameNumber(stepText);
    if (!step || step < 1) return { targets: [], errorCode: "invalid_target" };
    const first = startParsed.address.number;
    const last = endParsed.address.number;
    if (last < first) return { targets: [], errorCode: "range_reversed" };
    const targets: FrameAddress[] = [];
    for (let n = first; n <= last; n += step) {
      targets.push({ kind: "frame", number: n });
      if (targets.length > 5000) break;
    }
    return { targets };
  }

  const startNs =
    startParsed.address.kind === "time"
      ? parseTimeToNanoseconds(startParsed.address.text)
      : index && index.origin_tick && index.time_base
        ? (() => {
            const f = index.frames.find((x) => x.number === (startParsed.address as { kind: "frame"; number: number }).number);
            return f?.presentation_tick
              ? tickDeltaToNanoseconds(BigInt(f.presentation_tick) - BigInt(index.origin_tick!), index.time_base!)
              : null;
          })()
        : null;
  const endNs =
    endParsed.address.kind === "time"
      ? parseTimeToNanoseconds(endParsed.address.text)
      : index && index.origin_tick && index.time_base
        ? (() => {
            const f = index.frames.find((x) => x.number === (endParsed.address as { kind: "frame"; number: number }).number);
            return f?.presentation_tick
              ? tickDeltaToNanoseconds(BigInt(f.presentation_tick) - BigInt(index.origin_tick!), index.time_base!)
              : null;
          })()
        : null;
  const stepNs = parseTimeToNanoseconds(stepText);
  if (startNs === null || endNs === null || stepNs === null || stepNs <= 0n) {
    return { targets: [], errorCode: "invalid_time" };
  }
  if (endNs < startNs) return { targets: [], errorCode: "range_reversed" };
  const targets: FrameAddress[] = [];
  for (let cur = startNs; cur <= endNs; cur += stepNs) {
    targets.push({ kind: "time", text: formatNanoseconds(cur, "us") });
    if (targets.length > 5000) break;
  }
  return { targets };
}
