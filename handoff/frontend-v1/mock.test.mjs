// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createMockTransport, fixtureOutputDirectory } from "./mock.mjs";

const frame = number => ({ kind: "frame", number });
const time = text => ({ kind: "time", text });
const expectFailure = (promise, code) => assert.rejects(promise, error => error.code === code);
const approval = plan => ({
  plan_id: plan.plan_id, revision: plan.revision,
  accepted_confirmation_ids: plan.confirmations.map(item => item.confirmation_id),
});

async function openFixture(port, stream_index = 0) {
  const listing = await port.listDirectory("C:\\FrameClipperFixtures");
  const media = await port.openMedia(listing.entries[0].path);
  return { source: media.source, stream_index };
}

function still(input, overrides = {}) {
  return {
    ...input, kind: "still", mode: "native_pixels", format: "raw",
    targets: [frame(1), time("0.100"), frame(2)],
    output_directory: fixtureOutputDirectory, validation: "default", ...overrides,
  };
}

function clip(input, overrides = {}) {
  return {
    ...input, kind: "clip", mode: "stream_copy", container: "mkv", encoder: null,
    first: frame(2), last: time("0.500"), streams: [],
    output_directory: fixtureOutputDirectory, validation: "deep", ...overrides,
  };
}

test("self-drawn directory selection and partial index expose usable preview assets", async () => {
  const port = createMockTransport({ partialIndex: true });
  const root = await port.listDirectory("C:\\");
  assert.equal(root.entries.length, 2);
  const input = await openFixture(port);
  const page = await port.getIndex({ ...input, first: 1, limit: 10 });
  assert.equal(page.status, "partial");
  assert.equal(page.frame_count, null);
  assert.equal(page.indexed_through, 2);
  assert.equal(page.origin_tick, "2000");
  assert.equal(page.frames[1].presentation_tick, "2100");
  await expectFailure(port.getIndex({ ...input, stream_index: 3, first: 1, limit: 10 }), "video_stream_required");
  await expectFailure(port.requestPreview({ ...input, target: frame(3), request_id: "waiting", quality: "fit" }), "index_incomplete");
  port.finishIndex();
  const images = [];
  for (const number of [1, 2, 3, 4]) {
    const preview = await port.requestPreview({ ...input, target: frame(number), request_id: String(number), quality: "original" });
    assert.equal(preview.request_id, String(number));
    assert.equal(preview.frame.number, number);
    const bytes = await readFile(new URL(preview.image.url));
    assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(bytes.readUInt32BE(16), 192);
    assert.equal(bytes.readUInt32BE(20), 108);
    images.push(bytes.toString("base64"));
  }
  assert.equal(new Set(images).size, 4);
  const alternate = await port.getIndex({ ...input, stream_index: 4, first: 2, limit: 2 });
  assert.equal(alternate.frame_count, 4);
  assert.equal(alternate.frames[0].presentation_tick, "620");
});

test("preview replies retain source, stream and request identity when reordered", async () => {
  const pending = new Map();
  const port = createMockTransport({
    delayPreview: request => new Promise(resolve => pending.set(request.request_id, resolve)),
  });
  const input = await openFixture(port);
  const old = port.requestPreview({ ...input, target: time("00:00:00.100"), quality: "fit", request_id: "old" });
  const next = port.requestPreview({ ...input, stream_index: 4, target: frame(3), quality: "original", request_id: "new" });
  pending.get("new")();
  const latest = await next;
  assert.deepEqual([latest.request_id, latest.stream_index, latest.frame.number], ["new", 4, 3]);
  pending.get("old")();
  const stale = await old;
  assert.deepEqual([stale.request_id, stale.stream_index, stale.frame.number], ["old", 0, 2]);
  assert.deepEqual(stale.source, input.source);
});

test("still plans cover missing output settings, duplicate targets and explicit conversion", async () => {
  const port = createMockTransport();
  const input = await openFixture(port);
  const initial = await port.getSettings();
  const blocked = await port.planExport(still(input, { output_directory: null }));
  assert.equal(blocked.status, "blocked");
  assert.ok(blocked.warnings.some(item => item.code === "output_directory_required"));
  await expectFailure(port.startExport(approval(blocked)), "plan_blocked");
  await port.patchSettings(initial.revision, { output_directory: fixtureOutputDirectory, locale: "en" });
  await expectFailure(port.patchSettings(initial.revision, { precision: "us" }), "settings_stale");
  const raw = await port.planExport(still(input, { output_directory: null }));
  assert.equal(raw.status, "ready");
  assert.equal(raw.output_directory, fixtureOutputDirectory);
  assert.deepEqual(raw.frames, [1, 2]);
  assert.deepEqual(raw.filename_templates.slice(0, 2), ["Theater.mkv.1.{sequence}.raw", "Theater.mkv.1.{sequence}.raw.json"]);
  const task = await port.startExport(approval(raw));
  const phases = ["preflight", "running", "verifying", "committing", "succeeded"];
  const snapshots = phases.map(() => port.advanceTask(task.task_id));
  assert.deepEqual(snapshots.map(snapshot => snapshot.phase), phases);
  assert.deepEqual(snapshots[2].progress, { completed: 0, total: 2, unit: "items" });
  assert.deepEqual(snapshots.at(-1).result.output_paths, [
    "Theater.mkv.1.1.raw", "Theater.mkv.1.1.raw.json",
    "Theater.mkv.2.2.raw", "Theater.mkv.2.2.raw.json",
  ].map(name => fixtureOutputDirectory + "\\" + name));
  const png = await port.planExport(still(input, { mode: "lossless_image", format: "png", allow_duplicates: true }));
  assert.equal(png.status, "needs_confirmation");
  assert.deepEqual(png.frames, [1, 2, 2]);
  assert.deepEqual(png.confirmations.map(item => item.code), ["pixel_conversion"]);
  await expectFailure(port.startExport({ ...approval(png), accepted_confirmation_ids: [] }), "confirmation_required");
  assert.equal((await port.startExport(approval(png))).phase, "queued");
});

test("clip plans distinguish moved ranges, remux, re-encoding and incompatible streams", async () => {
  const port = createMockTransport();
  const input = await openFixture(port);
  const copy = await port.planExport(clip(input));
  assert.deepEqual([copy.requested_range.first, copy.requested_range.last, copy.requested_range.count], [2, 4, 3]);
  assert.deepEqual([copy.actual_range.first, copy.actual_range.last, copy.actual_range.count], [1, 4, 4]);
  assert.equal(copy.range_evidence, "estimated");
  assert.deepEqual(copy.confirmations.map(item => item.code), ["range_changed"]);
  const accurate = await port.planExport(clip(input, { mode: "frame_accurate" }));
  assert.deepEqual(accurate.actual_range, accurate.requested_range);
  assert.deepEqual(accurate.confirmations.map(item => item.code), ["will_reencode"]);
  const blocked = await port.planExport(clip(input, { container: "mp4" }));
  assert.equal(blocked.status, "blocked");
  assert.ok(blocked.warnings.some(item => item.code === "stream_incompatible"));
  const remux = await port.planExport(clip(input, {
    first: frame(1), container: "mp4", streams: [{ stream_index: 2, action: "separate" }],
  }));
  assert.equal(remux.status, "ready");
  assert.ok(remux.streams.some(item => item.action === "remux"));
  assert.deepEqual(remux.filename_templates, ["Theater.mkv.1.4.{sequence}.mp4", "Theater.mkv.1.4.{sequence}.s2.eng.ass"]);
});

test("tasks support monotonically ordered events, cancellation, retries and simulated results", async () => {
  const port = createMockTransport();
  const input = await openFixture(port);
  const plan = await port.planExport(clip(input));
  const events = [];
  const unsubscribe = port.subscribeToTasks(snapshot => events.push(snapshot));
  const first = await port.startExport(approval(plan));
  assert.equal((await port.startExport(approval(plan))).task_id, first.task_id);
  assert.equal(port.advanceTask(first.task_id).phase, "preflight");
  assert.equal(port.advanceTask(first.task_id).progress.total, null);
  const cancelled = await port.cancelTask(first.task_id);
  assert.equal(cancelled.phase, "cancelled");
  assert.equal((await port.cancelTask(first.task_id)).sequence, cancelled.sequence);
  const retry = await port.retryTask(first.task_id);
  assert.notEqual(retry.plan_id, plan.plan_id);
  await expectFailure(port.startExport({ ...approval(plan), plan_id: retry.plan_id }), "confirmation_required");
  const second = await port.startExport(approval(retry));
  for (let index = 0; index < 4; index++) port.advanceTask(second.task_id);
  await expectFailure(port.cancelTask(second.task_id), "commit_in_progress");
  const complete = port.advanceTask(second.task_id);
  assert.equal(complete.phase, "succeeded");
  assert.equal(complete.result.validation, "simulated");
  assert.deepEqual(complete.result.global_numbers, ["1"]);
  assert.equal((await port.getTask(second.task_id)).sequence, complete.sequence);
  for (const task of [first, second]) {
    const ordered = events.filter(event => event.task_id === task.task_id).map(event => event.sequence);
    assert.deepEqual(ordered, ordered.map((_, index) => index + 1));
  }
  const recoveringPlan = await port.planExport(clip(input));
  const recovering = await port.startExport(approval(recoveringPlan));
  assert.equal(port.advanceTask(recovering.task_id, "interrupted").phase, "interrupted");
  assert.equal((await port.retryTask(recovering.task_id)).status, "needs_confirmation");
  unsubscribe();
});

test("reopening the fixture invalidates old preflight approvals without altering queued tasks", async () => {
  const port = createMockTransport();
  const source = await openFixture(port);
  const old = await port.planExport(still(source));
  const queued = await port.startExport(approval(old));
  const unstarted = await port.planExport(still(source));
  const reopened = await openFixture(port);
  assert.notEqual(reopened.source.revision, source.source.revision);
  await expectFailure(port.startExport(approval(unstarted)), "source_changed");
  const failure = port.advanceTask(queued.task_id, "failed");
  assert.equal(failure.phase, "failed");
  assert.equal(failure.result, null);
  await expectFailure(port.retryTask(queued.task_id), "source_changed");
  assert.equal((await port.getAbout()).version, null);
});
