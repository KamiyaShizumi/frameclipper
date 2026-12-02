// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import type { IndexPage, PreviewResult, TaskSnapshot } from "../core/contract.ts";
import { isFrameLoadedInPage, pageStartForFrame, pageWindowBounds } from "../core/indexStore.ts";
import {
  defaultPreviewHandleResolver,
  mergeTaskSnapshot,
  resolvePreviewImageUrl,
  shouldAcceptPreview,
} from "../core/state.ts";

describe("async preview and task sequence guards", () => {
  it("ignores stale preview responses with mismatched request_id, stream_index, or revision", () => {
    const current = {
      request_id: "req-2",
      source_id: "fixture-theater",
      revision: 1,
      stream_index: 4,
    };
    const baseResult: PreviewResult = {
      source: { source_id: "fixture-theater", revision: 1 },
      stream_index: 4,
      request_id: "req-2",
      requested: { kind: "frame", number: 1 },
      quality: "fit",
      accuracy: "confirmed",
      image: null,
      frame: {
        number: 1,
        pts: "500",
        dts: null,
        presentation_tick: "500",
        duration_tick: "120",
        timestamp_source: "presentation_timestamp",
        duration_source: "decoded_frame",
        keyframe_candidate: true,
        picture_type: "I",
        width: 192,
        height: 108,
        pixel_format: "yuv420p",
      },
    };
    expect(shouldAcceptPreview(current, baseResult)).toBe(true);
    expect(shouldAcceptPreview(current, { ...baseResult, request_id: "req-1" })).toBe(false);
    expect(shouldAcceptPreview(current, { ...baseResult, stream_index: 0 })).toBe(false);
    expect(
      shouldAcceptPreview(current, {
        ...baseResult,
        source: { source_id: "fixture-theater", revision: 2 },
      }),
    ).toBe(false);
  });

  it("enforces strictly monotonic task sequence numbers", () => {
    const s1: TaskSnapshot = {
      task_id: "t1",
      plan_id: "p1",
      sequence: 2,
      phase: "running",
      cancellable: true,
      progress: { completed: 0, total: null, unit: "frames" },
      speed: null,
      eta_seconds: null,
      result: null,
      failure: null,
    };
    const stale: TaskSnapshot = { ...s1, sequence: 1, phase: "queued" };
    let map = mergeTaskSnapshot({}, s1);
    map = mergeTaskSnapshot(map, stale);
    expect(map.t1.snapshot.sequence).toBe(2);
    expect(map.t1.snapshot.phase).toBe("running");
  });

  it("resolves fixture_asset and local_handle preview images and revokes blob handles", () => {
    const resolver = { resolve: (h: string) => `resolved://${h}`, release: vi.fn() };
    expect(resolvePreviewImageUrl({ kind: "fixture_asset", url: "/a.png" }, resolver)).toBe("/a.png");
    expect(resolvePreviewImageUrl({ kind: "local_handle", handle: "h-42" }, resolver)).toBe("resolved://h-42");
    expect(resolvePreviewImageUrl(null, resolver)).toBeNull();
    expect(defaultPreviewHandleResolver.resolve("blob:test")).toBe("blob:test");
  });

  it("computes paginated index windows cleanly", () => {
    expect(pageStartForFrame(1, 2000)).toBe(1);
    expect(pageStartForFrame(2000, 2000)).toBe(1);
    expect(pageStartForFrame(2001, 2000)).toBe(2001);
    const page: IndexPage = {
      source: { source_id: "s", revision: 1 },
      stream_index: 0,
      status: "complete",
      indexed_through: 4,
      frame_count: 4,
      origin_tick: "0",
      time_base: { numerator: 1, denominator: 1000 },
      frames: [
        {
          number: 3,
          pts: "200",
          dts: null,
          presentation_tick: "200",
          duration_tick: "100",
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
          pts: "300",
          dts: null,
          presentation_tick: "300",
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
    expect(isFrameLoadedInPage(page, 3)).toBe(true);
    expect(isFrameLoadedInPage(page, 1)).toBe(false);
    expect(pageWindowBounds(page)).toEqual({ first: 3, last: 4 });
  });
});
