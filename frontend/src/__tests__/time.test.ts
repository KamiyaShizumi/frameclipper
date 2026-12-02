// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";
import type { IndexPage } from "../core/contract.ts";
import {
  expandIntervalTargets,
  formatRelativeTime,
  parseBatchTargets,
  parseTimeToNanoseconds,
  resolveTimeInIndex,
} from "../core/time.ts";

const sampleIndex: IndexPage = {
  source: { source_id: "fixture-theater", revision: 1 },
  stream_index: 0,
  status: "complete",
  indexed_through: 4,
  frame_count: 4,
  origin_tick: "2000",
  time_base: { numerator: 1, denominator: 1000 },
  frames: [
    {
      number: 1,
      pts: "2000",
      dts: null,
      presentation_tick: "2000",
      duration_tick: "100",
      timestamp_source: "presentation_timestamp",
      duration_source: "decoded_frame",
      keyframe_candidate: true,
      picture_type: "I",
      width: 192,
      height: 108,
      pixel_format: "yuv420p",
    },
    {
      number: 2,
      pts: "2100",
      dts: null,
      presentation_tick: "2100",
      duration_tick: "150",
      timestamp_source: "presentation_timestamp",
      duration_source: "decoded_frame",
      keyframe_candidate: false,
      picture_type: "B",
      width: 192,
      height: 108,
      pixel_format: "yuv420p",
    },
    {
      number: 3,
      pts: "2250",
      dts: null,
      presentation_tick: "2250",
      duration_tick: "150",
      timestamp_source: "presentation_timestamp",
      duration_source: "decoded_frame",
      keyframe_candidate: false,
      picture_type: "B",
      width: 192,
      height: 108,
      pixel_format: "yuv420p",
    },
    {
      number: 4,
      pts: "2400",
      dts: null,
      presentation_tick: "2400",
      duration_tick: "100",
      timestamp_source: "presentation_timestamp",
      duration_source: "decoded_frame",
      keyframe_candidate: false,
      picture_type: "P",
      width: 192,
      height: 108,
      pixel_format: "yuv420p",
    },
  ],
};

describe("exact rational time math", () => {
  it("formats relative time in ms and us using BigInt", () => {
    expect(formatRelativeTime("2250", "2000", { numerator: 1, denominator: 1000 }, "ms")).toBe("00:00:00.250");
    expect(formatRelativeTime("2250", "2000", { numerator: 1, denominator: 1000 }, "us")).toBe("00:00:00.250000");
  });

  it("maps 0.250s to frame #3 on [PTS_i, PTS_i + duration_i) boundary", () => {
    const resolved = resolveTimeInIndex("0.250", sampleIndex);
    expect(resolved.frame?.number).toBe(3);
  });

  it("rejects invalid time strings and allows exact tail when allowTail=true", () => {
    expect(parseTimeToNanoseconds("bad")).toBeNull();
    expect(resolveTimeInIndex("0.500", sampleIndex, false).errorCode).toBe("time_out_of_range");
    expect(resolveTimeInIndex("0.500", sampleIndex, true).frame?.number).toBe(4);
  });

  it("parses batch targets and expands interval targets", () => {
    const batch = parseBatchTargets("1, t:0.100, f:3", "frame");
    expect(batch.targets).toEqual([
      { kind: "frame", number: 1 },
      { kind: "time", text: "0.100" },
      { kind: "frame", number: 3 },
    ]);

    const interval = expandIntervalTargets("1", "4", "frame", "2", sampleIndex);
    expect(interval.targets).toEqual([
      { kind: "frame", number: 1 },
      { kind: "frame", number: 3 },
    ]);
  });
});
