// SPDX-License-Identifier: GPL-3.0-or-later

const fixtureDirectory = "C:\\FrameClipperFixtures";
const fixtureFile = fixtureDirectory + "\\Theater.mkv";
export const fixtureOutputDirectory = "C:\\FrameClipperExports";
const timeBase = { numerator: 1, denominator: 1000 };
const frameImages = [
  new URL("./fixtures/preview-1.png", import.meta.url).href,
  new URL("./fixtures/preview-2.png", import.meta.url).href,
  new URL("./fixtures/preview-3.png", import.meta.url).href,
  new URL("./fixtures/preview-4.png", import.meta.url).href,
];
const terminal = new Set(["succeeded", "failed", "cancelled", "interrupted"]);
const taskSteps = ["queued", "preflight", "running", "verifying", "committing", "succeeded"];

export class MockFailure extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

const clone = value => structuredClone(value);
const notice = (code, details = {}) => ({ code, details });

function frameTable(streamIndex) {
  const ticks = streamIndex === 4 ? [500, 620, 850, 1000, 1100] : [2000, 2100, 2250, 2400, 2500];
  return ticks.slice(0, -1).map((tick, index) => ({
    number: index + 1, pts: String(tick), dts: null, presentation_tick: String(tick),
    duration_tick: String(ticks[index + 1] - tick), timestamp_source: "presentation_timestamp",
    duration_source: "decoded_frame", keyframe_candidate: index === 0,
    picture_type: ["I", "B", "B", "P"][index], width: 192, height: 108, pixel_format: "yuv420p",
  }));
}

function stream(index, kind, codec, title, details, language = null) {
  return {
    index, kind, codec, title, language,
    time_base: kind === "attached_picture" ? null : timeBase,
    details,
  };
}

const streams = [
  stream(0, "video", "h264", "Main camera", { width: 192, height: 108, pix_fmt: "yuv420p" }),
  stream(1, "audio", "flac", "Main audio", { sample_rate: "48000", channels: 2 }, "eng"),
  stream(2, "subtitle", "ass", "English", {}, "eng"),
  stream(3, "attached_picture", "png", "Cover", { disposition: { attached_pic: 1 } }),
  stream(4, "video", "h264", "Alternate camera", { width: 192, height: 108, pix_fmt: "yuv420p" }),
];

function decimalNanoseconds(text) {
  if (typeof text !== "string" || text.length > 40) throw new MockFailure("invalid_time");
  const match = /^(?:(\d+):([0-5]\d):([0-5]\d)|(\d+))(?:\.(\d{1,9}))?$/.exec(text.trim());
  if (!match) throw new MockFailure("invalid_time");
  const [, hours, minutes, seconds, plain, fraction = ""] = match;
  const whole = plain ? BigInt(plain) : BigInt(hours) * 3600n + BigInt(minutes) * 60n + BigInt(seconds);
  return whole * 1_000_000_000n + BigInt(fraction.padEnd(9, "0"));
}

function resolveAddress(table, target, indexed, allowTail = false) {
  let frame;
  if (target.kind === "frame") {
    if (Number.isInteger(target.number) && target.number > 0) frame = table[target.number - 1];
  } else if (target.kind === "time") {
    const nanoseconds = decimalNanoseconds(target.text);
    const origin = BigInt(table[0].presentation_tick);
    const last = table.at(-1);
    const tail = BigInt(last.presentation_tick) + BigInt(last.duration_tick);
    frame = table.find(item => {
      const start = BigInt(item.presentation_tick) - origin;
      const end = start + BigInt(item.duration_tick);
      return nanoseconds >= start * 1_000_000n && nanoseconds < end * 1_000_000n;
    });
    if (!frame && allowTail && nanoseconds === (tail - origin) * 1_000_000n) frame = last;
  } else {
    throw new MockFailure("invalid_target");
  }
  if (!frame) throw new MockFailure(target.kind === "frame" ? "frame_out_of_range" : "time_out_of_range");
  if (frame.number > indexed) throw new MockFailure("index_incomplete", { indexed_through: indexed });
  return frame;
}

function frameRange(first, last) {
  if (last.number < first.number) throw new MockFailure("range_reversed");
  return {
    first: first.number, last: last.number, count: last.number - first.number + 1,
    start_tick: first.presentation_tick,
    exclusive_end_tick: String(BigInt(last.presentation_tick) + BigInt(last.duration_tick)),
  };
}

function buildStillPlan(request, table, indexed, plan, confirm) {
  if (request.targets.length === 0) throw new MockFailure("targets_required");
  const requested = request.targets.map(target => resolveAddress(table, target, indexed).number);
  plan.frames = request.allow_duplicates ? requested : [...new Set(requested)];
  if (requested.length !== plan.frames.length) {
    plan.warnings.push(notice("duplicates_removed", { requested: requested.length, retained: plan.frames.length }));
  }
  if (request.mode === "native_pixels" && request.format === "raw") return;
  if (request.mode === "lossless_image" && request.format === "png") {
    confirm("pixel_conversion", { from: "yuv420p", to: "rgb24" });
    return;
  }
  plan.status = "blocked";
  plan.warnings.push(notice("format_unsupported", { format: request.format, mode: request.mode }));
}

function buildClipPlan(request, table, indexed, plan, confirm) {
  const first = resolveAddress(table, request.first, indexed, true);
  const last = resolveAddress(table, request.last, indexed, true);
  plan.requested_range = frameRange(first, last);
  const copy = request.mode === "stream_copy";
  plan.actual_range = frameRange(copy ? table[0] : first, last);
  plan.range_evidence = copy ? "estimated" : "verified";
  if (copy && first.number !== plan.actual_range.first) {
    confirm("range_changed", { requested_first: first.number, actual_first: plan.actual_range.first });
  }
  if (!copy) confirm("will_reencode", { stream_index: request.stream_index });
  const selection = new Map(request.streams.map(item => [item.stream_index, item.action]));
  plan.streams = streams.map(item => {
    const strategy = selection.get(item.index) ?? "retain";
    if (strategy === "exclude" && item.index !== request.stream_index) {
      confirm("stream_excluded", { stream_index: item.index });
      return { stream_index: item.index, action: "exclude" };
    }
    if (strategy === "separate" && item.kind === "subtitle") return { stream_index: item.index, action: "separate" };
    if (strategy !== "retain" || (request.container !== "mkv" && item.kind === "subtitle")) {
      plan.status = "blocked";
      plan.warnings.push(notice("stream_incompatible", { stream_index: item.index, container: request.container }));
      return { stream_index: item.index, action: "unsupported" };
    }
    const action = item.index === request.stream_index && !copy
      ? "lossless_encode"
      : request.container === "mkv" ? "copy" : "remux";
    return { stream_index: item.index, action };
  });
}

function filesFor(plan, filename) {
  const number = "{sequence}";
  if (plan.request.kind === "clip") {
    const range = plan.actual_range;
    const main = `${filename}.${range.first}.${range.last}.${number}`;
    const separate = plan.streams.filter(item => item.action === "separate")
      .map(item => `${main}.s${item.stream_index}.eng.ass`);
    return [`${main}.${plan.request.container}`, ...separate];
  }
  return plan.frames.flatMap(frame => {
    const main = `${filename}.${frame}.${number}.${plan.request.format}`;
    return plan.request.format === "raw" ? [main, main + ".json"] : [main];
  });
}

function approved(plan, approval) {
  const accepted = new Set(approval.accepted_confirmation_ids);
  return accepted.size === approval.accepted_confirmation_ids.length &&
    accepted.size === plan.confirmations.length &&
    plan.confirmations.every(item => accepted.has(item.confirmation_id));
}

function taskProgress(phase, plan) {
  if (phase === "running") return { completed: 0, total: null, unit: "frames" };
  if (phase === "verifying") return { completed: 0, total: plan.expected_outputs, unit: "items" };
  return null;
}

export function createMockTransport({ partialIndex = false, delayPreview = async () => {} } = {}) {
  const plans = new Map();
  const tasks = new Map();
  const listeners = new Set();
  const startedPlans = new Map();
  let opened = null;
  let revision = 0;
  let outputSequence = 0n;
  let indexComplete = !partialIndex;
  let settings = { revision: 1, locale: "zh-CN", output_directory: null, precision: "ms", validation: "default", shortcuts: {} };

  function assertSource(source) {
    if (!opened || source.source_id !== opened.source.source_id || source.revision !== opened.source.revision) {
      throw new MockFailure("source_changed");
    }
  }

  function getFrameTable({ source, stream_index }) {
    assertSource(source);
    if (stream_index !== 0 && stream_index !== 4) throw new MockFailure("video_stream_required");
    return frameTable(stream_index);
  }

  function indexedThrough(table) {
    return indexComplete ? table.length : 2;
  }

  function planRequest(request) {
    const table = getFrameTable(request);
    const filename = opened.identity.path.split(/[\\/]/).at(-1);
    const plan = {
      plan_id: `fixture-plan-${plans.size + 1}`, revision: 1, request: clone(request),
      status: "ready", requested_range: null, actual_range: null, range_evidence: null,
      frames: [], streams: [], warnings: [], confirmations: [], expected_outputs: 0,
      output_directory: request.output_directory ?? settings.output_directory, filename_templates: [],
    };
    const confirm = (code, details) => plan.confirmations.push({
      ...notice(code, details), confirmation_id: `${plan.plan_id}-${plan.confirmations.length + 1}`,
    });
    if (request.kind === "still") buildStillPlan(request, table, indexedThrough(table), plan, confirm);
    else buildClipPlan(request, table, indexedThrough(table), plan, confirm);
    if (!plan.output_directory) {
      plan.status = "blocked";
      plan.warnings.push(notice("output_directory_required"));
    }
    if (plan.status === "ready" && plan.confirmations.length > 0) plan.status = "needs_confirmation";
    if (plan.status !== "blocked") {
      plan.expected_outputs = request.kind === "clip" ? 1 : plan.frames.length;
      plan.filename_templates = filesFor(plan, filename);
    }
    plans.set(plan.plan_id, plan);
    return clone(plan);
  }

  function getTask(taskId) {
    const task = tasks.get(taskId);
    if (!task) throw new MockFailure("task_not_found");
    return task;
  }

  function publish(task) {
    for (const listener of listeners) listener(clone(task));
    return clone(task);
  }

  function complete(plan) {
    const globalNumbers = Array.from({ length: plan.expected_outputs }, () => String(++outputSequence));
    const filesPerOutput = plan.filename_templates.length / plan.expected_outputs;
    return {
      output_paths: plan.filename_templates.map((name, index) =>
        plan.output_directory + "\\" + name.replace("{sequence}", globalNumbers[Math.floor(index / filesPerOutput)])),
      global_numbers: globalNumbers, actual_range: plan.actual_range,
      frames: plan.frames, streams: plan.streams, validation: "simulated", warnings: plan.warnings,
    };
  }

  return {
    mode: "mock",
    async openMedia(path) {
      if (path !== fixtureFile) throw new MockFailure("source_unavailable", { path });
      indexComplete = !partialIndex;
      opened = {
        contract_version: 1, source: { source_id: "fixture-theater", revision: ++revision },
        identity: { path, file_id: null, byte_length: 0, modified_unix_ns: "0", sha256: "0".repeat(64) },
        tool_version: "mock", status: "probed", format: { format_name: "matroska", duration: "1.1" },
        streams, chapters: [],
      };
      return clone(opened);
    },
    async listDirectory(directory) {
      const options = {
        "C:\\": [
          { name: "FrameClipperFixtures", path: fixtureDirectory, kind: "directory" },
          { name: "FrameClipperExports", path: fixtureOutputDirectory, kind: "directory" },
        ],
        [fixtureDirectory]: [{ name: "Theater.mkv", path: fixtureFile, kind: "file" }],
        [fixtureOutputDirectory]: [],
      };
      if (!Object.hasOwn(options, directory)) throw new MockFailure("directory_unavailable", { directory });
      return { directory, parent: directory === "C:\\" ? null : "C:\\", entries: options[directory] };
    },
    async getIndex(request) {
      if (!Number.isInteger(request.first) || request.first < 1 || !Number.isInteger(request.limit) ||
          request.limit < 1 || request.limit > 2000) throw new MockFailure("invalid_index_page");
      const table = getFrameTable(request);
      const indexed = indexedThrough(table);
      return clone({
        source: request.source, stream_index: request.stream_index, status: indexComplete ? "complete" : "partial",
        indexed_through: indexed, frame_count: indexComplete ? table.length : null,
        origin_tick: table[0].presentation_tick, time_base: timeBase,
        frames: table.slice(request.first - 1, Math.min(request.first - 1 + request.limit, indexed)),
      });
    },
    async requestPreview(request) {
      const table = getFrameTable(request);
      const frame = resolveAddress(table, request.target, indexedThrough(table));
      const snapshot = clone(request);
      await delayPreview(snapshot);
      return {
        source: snapshot.source, stream_index: snapshot.stream_index, request_id: snapshot.request_id,
        requested: snapshot.target, quality: snapshot.quality, frame, accuracy: "confirmed",
        image: { kind: "fixture_asset", url: frameImages[frame.number - 1] },
      };
    },
    async planExport(request) {
      return planRequest(request);
    },
    async startExport(approval) {
      const plan = plans.get(approval.plan_id);
      if (!plan || approval.revision !== plan.revision) throw new MockFailure("plan_stale");
      assertSource(plan.request.source);
      if (plan.status === "blocked") throw new MockFailure("plan_blocked");
      if (!approved(plan, approval)) throw new MockFailure("confirmation_required");
      if (startedPlans.has(plan.plan_id)) return clone(getTask(startedPlans.get(plan.plan_id)));
      const task = {
        task_id: `fixture-task-${tasks.size + 1}`, plan_id: plan.plan_id, sequence: 1, phase: "queued",
        cancellable: true, progress: null, speed: null, eta_seconds: null, result: null, failure: null,
      };
      tasks.set(task.task_id, task);
      startedPlans.set(plan.plan_id, task.task_id);
      return publish(task);
    },
    async getTask(taskId) {
      return clone(getTask(taskId));
    },
    async cancelTask(taskId) {
      const task = getTask(taskId);
      if (terminal.has(task.phase)) return clone(task);
      if (!task.cancellable) throw new MockFailure("commit_in_progress");
      Object.assign(task, { phase: "cancelled", sequence: task.sequence + 1, cancellable: false });
      return publish(task);
    },
    async retryTask(taskId) {
      const task = getTask(taskId);
      if (!["failed", "cancelled", "interrupted"].includes(task.phase)) throw new MockFailure("retry_unavailable");
      return planRequest(plans.get(task.plan_id).request);
    },
    subscribeToTasks(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async getSettings() {
      return clone(settings);
    },
    async patchSettings(revisionToPatch, patch) {
      if (revisionToPatch !== settings.revision) throw new MockFailure("settings_stale");
      settings = { ...settings, ...clone(patch), revision: settings.revision + 1 };
      return clone(settings);
    },
    async getAbout() {
      return {
        name: "Frame Clipper", developer: "KamiyaShizumi", developer_url: "https://github.com/KamiyaShizumi",
        license: "GPL-3.0-or-later", version: null, compiled_iso_week: null, tool_version: null,
      };
    },
    finishIndex() {
      indexComplete = true;
    },
    advanceTask(taskId, outcome) {
      const task = getTask(taskId);
      if (terminal.has(task.phase)) return clone(task);
      const phase = outcome ?? taskSteps[taskSteps.indexOf(task.phase) + 1];
      const plan = plans.get(task.plan_id);
      Object.assign(task, {
        phase, sequence: task.sequence + 1,
        cancellable: !terminal.has(phase) && phase !== "committing",
        progress: taskProgress(phase, plan),
        result: phase === "succeeded" ? complete(plan) : null,
        failure: phase === "failed" ? notice("fixture_export_failed") : null,
      });
      return publish(task);
    },
  };
}
