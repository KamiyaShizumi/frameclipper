// SPDX-License-Identifier: GPL-3.0-or-later

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMockTransport, fixtureOutputDirectory } from "@mock";
import { App } from "../App.tsx";
import type { DesktopFrontendTransport, FrontendTransport, PreviewRequest, PreviewResult } from "../core/contract.ts";
import { en } from "../i18n/en.ts";
import { zhCN } from "../i18n/zh-CN.ts";

async function openTheaterViaPicker(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getAllByRole("button", { name: /打开媒体|Open Media/i })[0]);
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByText("FrameClipperFixtures"));
  const fileOption = await within(dialog).findByText("Theater.mkv");
  await user.click(fileOption);
  await user.click(within(dialog).getByRole("button", { name: /打开文件|Open File/i }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

describe("Frame Clipper frontend integration against mock transport", () => {
  it("hides empty results, discloses validation, and keeps repeat handling specific to multi-frame exports", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    render(<App transport={mock} mockHandle={mock} />);
    await openTheaterViaPicker(user);
    expect(screen.queryByRole("region", { name: zhCN.planCard.title })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: zhCN.tasks.title })).not.toBeInTheDocument();
    const more = screen.getByRole("button", { name: zhCN.workspace.advanced });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("tab", { name: zhCN.exportPanel.validationDeep })).not.toBeInTheDocument();
    await user.click(more);
    const deep = screen.getByRole("tab", { name: zhCN.exportPanel.validationDeep });
    await user.click(deep);
    const repeats = () => screen.queryByRole("checkbox", { name: new RegExp(zhCN.exportPanel.allowDuplicates) });
    expect(repeats()).not.toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.targetBatch }));
    expect(repeats()).toBeVisible();
    await user.click(more);
    expect(deep).not.toBeVisible();
    await user.click(more);
    expect(deep).toHaveAttribute("aria-selected", "true");
  });

  it("navigates compact controls by keyboard without accidentally seeking the video", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    render(<App transport={mock} mockHandle={mock} />);
    await openTheaterViaPicker(user);
    const gear = screen.getByRole("button", { name: zhCN.transport.stepGearLabel });
    await user.click(gear);
    await user.keyboard("{End}{Enter}");
    expect(gear).toHaveTextContent("30");
    await user.keyboard("{ArrowUp}{Home}{Escape}");
    expect(gear).toHaveAttribute("aria-expanded", "false");
    expect(gear).toHaveTextContent("30");
    const still = screen.getByRole("tab", { name: zhCN.exportPanel.modeStill });
    const clip = screen.getByRole("tab", { name: zhCN.exportPanel.modeClip });
    still.focus();
    await user.keyboard("{ArrowRight}");
    expect(clip).toHaveAttribute("aria-selected", "true");
    expect(clip).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(still).toHaveFocus();
    expect(still).toHaveAttribute("aria-selected", "true");
    expect(screen.getByAltText("第 1 帧")).toBeInTheDocument();
  });

  it("distinguishes 16-bit HDR PNG, separate RPU sidecars, Profile 8.1 stream copy, and Profile 7 clip limits", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport();
    const planExport = vi.fn(mock.planExport);
    const transport: FrontendTransport = {
      ...mock,
      mode: "live",
      planExport,
      async openMedia(path) {
        const result = await mock.openMedia(path);
        return {
          ...result,
          format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", tags: { major_brand: "mp42" } },
          streams: result.streams.map((stream) => {
            if (stream.index === 0) {
              return {
                ...stream,
                codec: "hevc",
                details: {
                  ...stream.details,
                  codec_name: "hevc",
                  codec_tag_string: "hvc1",
                  pix_fmt: "yuv420p10le",
                  color_primaries: "bt2020",
                  color_transfer: "smpte2084",
                  color_space: "bt2020nc",
                  color_range: "tv",
                  side_data_list: [
                    {
                      dv_profile: 7,
                      dv_bl_signal_compatibility_id: 6,
                      rpu_present_flag: 1,
                      el_present_flag: 1,
                      bl_present_flag: 1,
                    },
                  ],
                },
              };
            }
            if (stream.index === 4) {
              return {
                ...stream,
                codec: "hevc",
                details: {
                  ...stream.details,
                  codec_name: "hevc",
                  codec_tag_string: "hvc1",
                  pix_fmt: "yuv420p10le",
                  color_primaries: "bt2020",
                  color_transfer: "smpte2084",
                  color_space: "bt2020nc",
                  color_range: "tv",
                  side_data_list: [
                    {
                      dv_profile: 8,
                      dv_bl_signal_compatibility_id: 1,
                      rpu_present_flag: 1,
                      el_present_flag: 0,
                      bl_present_flag: 1,
                    },
                  ],
                },
              };
            }
            return stream;
          }),
        };
      },
    };
    render(<App transport={transport} />);
    await openTheaterViaPicker(user);

    // Still mode: 16-bit HDR PNG preserves static HDR info without embedding RPU; RPU archived separately
    expect(await screen.findByText(zhCN.exportPanel.hdrPngHint)).toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.rpuHint)).toBeInTheDocument();

    // Format selector disables PPM/PAM for HDR sources
    await user.click(screen.getByRole("button", { name: zhCN.exportPanel.stillFormat }));
    expect(screen.getByRole("option", { name: new RegExp(zhCN.stillFormats.ppm) })).toBeDisabled();
    expect(screen.getByRole("option", { name: new RegExp(zhCN.stillFormats.pam) })).toBeDisabled();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: zhCN.exportPanel.stillMode }));
    await user.click(screen.getByRole("option", { name: zhCN.exportPanel.nativePixelsMode }));
    expect(screen.queryByText(zhCN.exportPanel.hdrPngHint)).not.toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.rpuHint)).toBeInTheDocument();

    // Clip mode on Profile 7: explicit unsupported alert, preflight disabled, quick switch to still
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeClip }));
    expect(screen.getByText(zhCN.exportPanel.clipProfile7Title)).toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.clipProfile7Hint)).toBeInTheDocument();
    expect(screen.queryByText(zhCN.exportPanel.clipScope)).not.toBeInTheDocument();
    const preflightBtn = screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) });
    expect(preflightBtn).toBeDisabled();

    // Switch to Profile 8.1 stream (#4): stream copy becomes available and preserves RPU
    await user.click(screen.getByRole("button", { name: zhCN.mediaSummary.activeVideoStream }));
    await user.click(screen.getByRole("option", { name: /Alternate camera/ }));
    expect(screen.queryByText(zhCN.exportPanel.clipProfile7Hint)).not.toBeInTheDocument();
    expect(await screen.findByText(zhCN.exportPanel.clipProfile81ReadyTitle)).toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.clipDolbyHint)).toBeInTheDocument();
    expect(preflightBtn).toBeEnabled();

    // Back to Profile 7 -> quick switch button returns to Still mode
    await user.click(screen.getByRole("button", { name: zhCN.mediaSummary.activeVideoStream }));
    await user.click(screen.getByRole("option", { name: /Main camera/ }));
    expect(await screen.findByText(zhCN.exportPanel.clipProfile7Title)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.exportPanel.switchToStill }));
    expect(screen.getByText(zhCN.exportPanel.rpuHint)).toBeInTheDocument();
    expect(planExport).not.toHaveBeenCalled();
  });

  it("blocks unsupported HLG/Profile 5 PNG and non-DV clip sources while surfacing localized backend errors", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });

    let failMode: "none" | "hdr_png" | "clip_profile" = "hdr_png";
    const transport: FrontendTransport = {
      ...mock,
      mode: "live",
      async openMedia(path) {
        const result = await mock.openMedia(path);
        return {
          ...result,
          format: { format_name: "matroska,webm" },
          streams: result.streams.map((stream) => {
            if (stream.index === 0) {
              // HLG 10-bit source: PNG unavailable, RAW supported
              return {
                ...stream,
                codec: "hevc",
                details: {
                  ...stream.details,
                  codec_name: "hevc",
                  pix_fmt: "yuv420p10le",
                  color_primaries: "bt2020",
                  color_transfer: "arib-std-b67",
                  color_space: "bt2020nc",
                  color_range: "tv",
                },
              };
            }
            if (stream.index === 4) {
              // Profile 8.1 inside MKV container -> clip container unsupported
              return {
                ...stream,
                codec: "hevc",
                details: {
                  ...stream.details,
                  codec_name: "hevc",
                  codec_tag_string: "hvc1",
                  pix_fmt: "yuv420p10le",
                  color_primaries: "bt2020",
                  color_transfer: "smpte2084",
                  color_space: "bt2020nc",
                  color_range: "tv",
                  side_data_list: [
                    { dv_profile: 8, dv_bl_signal_compatibility_id: 1, rpu_present_flag: 1, el_present_flag: 0, bl_present_flag: 1 },
                  ],
                },
              };
            }
            return stream;
          }),
        };
      },
      async planExport(request) {
        if (failMode === "hdr_png") {
          throw { code: "hdr_png_unavailable", details: {} };
        }
        if (failMode === "clip_profile") {
          throw { code: "clip_profile_unsupported", details: {} };
        }
        return mock.planExport(request);
      },
    };

    render(<App transport={transport} />);
    await openTheaterViaPicker(user);

    // HLG stream with default PNG selected shows unavailable alert + disabled preflight + quick switch to RAW
    expect(await screen.findByText(zhCN.exportPanel.stillFormatUnavailableTitle)).toBeInTheDocument();
    const preflightBtn = screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) });
    expect(preflightBtn).toBeDisabled();
    await user.click(screen.getByRole("button", { name: zhCN.exportPanel.switchToRaw }));
    expect(preflightBtn).toBeEnabled();

    // Backend error re-localizes immediately when switching zh-CN -> en
    await user.click(preflightBtn);
    expect(await screen.findByText(zhCN.formatNotice({ code: "hdr_png_unavailable", details: {} }).title)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.language }));
    expect(await screen.findByText(en.formatNotice({ code: "hdr_png_unavailable", details: {} }).title)).toBeInTheDocument();

    // Switching back to zh-CN and checking Clip mode on Profile 8.1 inside MKV shows container unsupported
    await user.click(screen.getByRole("button", { name: en.language }));
    await user.click(screen.getByRole("button", { name: zhCN.mediaSummary.activeVideoStream }));
    await user.click(screen.getByRole("option", { name: /Alternate camera/ }));
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeClip }));
    expect(await screen.findByText(zhCN.exportPanel.clipContainerUnsupportedTitle)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) })).toBeDisabled();
  });

  it("recovers an expired full index before showing the Profile 8.1 clip plan", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });

    let rebuilding = false;
    let completed = false;
    const pendingPage = async (request: Parameters<FrontendTransport["getIndex"]>[0]) => ({
      ...await mock.getIndex(request), status: "partial" as const, indexing: true, frame_count: null,
    });
    const startFullIndex = vi.fn<NonNullable<DesktopFrontendTransport["startFullIndex"]>>(async (request) => {
      rebuilding = true;
      return pendingPage({ ...request, first: 1, limit: 1 });
    });
    const transport: DesktopFrontendTransport = {
      ...mock,
      mode: "live",
      startFullIndex,
      getIndex(request) {
        return rebuilding && !completed ? pendingPage(request) : mock.getIndex(request);
      },
      async openMedia(path) {
        const result = await mock.openMedia(path);
        return {
          ...result,
          format: { format_name: "mov,mp4,m4a,3gp,3g2,mj2", tags: { major_brand: "mp42" } },
          streams: result.streams.map((stream) =>
            stream.index !== 0
              ? stream
              : {
                  ...stream,
                  codec: "hevc",
                  details: {
                    ...stream.details,
                    codec_name: "hevc",
                    codec_tag_string: "hvc1",
                    pix_fmt: "yuv420p10le",
                    color_primaries: "bt2020",
                    color_transfer: "smpte2084",
                    color_space: "bt2020nc",
                    color_range: "tv",
                    side_data_list: [
                      {
                        dv_profile: 8,
                        dv_bl_signal_compatibility_id: 1,
                        rpu_present_flag: 1,
                        el_present_flag: 0,
                        bl_present_flag: 1,
                      },
                    ],
                  },
                },
          ),
        };
      },
      async planExport(request) {
        if (!completed) throw { code: "clip_full_index_required", details: {} };
        return {
          plan_id: "plan-81",
          revision: 1,
          request,
          status: "ready",
          requested_range: { first: 1, last: 4, count: 4, start_tick: "0", exclusive_end_tick: "400" },
          actual_range: { first: 1, last: 4, count: 4, start_tick: "0", exclusive_end_tick: "400" },
          range_evidence: "verified",
          frames: [1, 2, 3, 4],
          streams: [{ stream_index: 0, action: "copy" }],
          warnings: [],
          confirmations: [],
          output_directory: fixtureOutputDirectory,
          expected_outputs: 1,
          filename_templates: ["clip_{sequence}.mp4"],
        };
      },
    };

    render(<App transport={transport} />);
    await openTheaterViaPicker(user);
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeClip }));
    const clipEndInput = screen.getByLabelText(zhCN.exportPanel.clipEnd);
    await user.type(clipEndInput, "4");
    const preflight = screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) });
    await user.click(preflight);
    const staleNotice = zhCN.formatNotice({ code: "clip_full_index_required", details: {} }).title;
    expect(await screen.findByText(staleNotice)).toBeInTheDocument();
    expect(preflight).toBeDisabled();
    expect(screen.queryByText(zhCN.exportPanel.clipProfile81ReadyBadge)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.indexOptions.buildFull }));
    expect(startFullIndex).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(staleNotice)).not.toBeInTheDocument();
    expect(preflight).toBeDisabled();
    completed = true;
    await waitFor(() => expect(preflight).toBeEnabled(), { timeout: 3500 });
    await user.click(preflight);
    expect(await screen.findByText(zhCN.planCard.remuxPreservesRpu)).toBeInTheDocument();
  });

  it("offers RAW recovery on the failed HDR PNG task and keeps the selection for a fresh preflight", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });
    const startExport = vi.fn(mock.startExport);
    const planExport = vi.fn(mock.planExport);
    const transport: FrontendTransport = {
      ...mock,
      mode: "live",
      startExport,
      planExport,
      async openMedia(path) {
        const source = await mock.openMedia(path);
        return { ...source, streams: source.streams.map((stream) => stream.index !== 0 ? stream : {
          ...stream,
          details: { ...stream.details, pix_fmt: "yuv420p10le", color_primaries: "bt2020",
            color_transfer: "smpte2084", color_space: "bt2020nc", color_range: "tv" },
        }) };
      },
      async getTask(id) {
        const task = await mock.getTask(id);
        return { ...task, phase: "failed", sequence: task.sequence + 1, cancellable: false,
          failure: { code: "hdr_png_metadata_unconfirmed", details: {} } };
      },
    };
    render(<App transport={transport} />);
    await openTheaterViaPicker(user);
    const preflight = screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) });
    await user.click(preflight);
    const start = await screen.findByRole("button", { name: new RegExp(zhCN.planCard.startExport) });
    const plan = screen.getByRole("region", { name: zhCN.planCard.title });
    for (const check of within(plan).queryAllByRole("checkbox")) await user.click(check);
    await user.click(start);

    const queue = screen.getByRole("region", { name: zhCN.tasks.title });
    const recover = await within(queue).findByRole("button", { name: zhCN.exportPanel.switchToRaw });
    expect(within(queue).getByText(zhCN.formatNotice({ code: "hdr_png_metadata_unconfirmed", details: {} }).title))
      .toBeInTheDocument();
    await user.click(recover);
    expect(within(queue).queryByRole("button", { name: zhCN.exportPanel.switchToRaw })).not.toBeInTheDocument();
    expect(startExport).toHaveBeenCalledTimes(1);
    expect(planExport).toHaveBeenCalledTimes(1);
    await user.click(preflight);
    expect(planExport.mock.calls[1]?.[0]).toMatchObject({ kind: "still", format: "raw", mode: "native_pixels",
      targets: planExport.mock.calls[0]?.[0].kind === "still" ? planExport.mock.calls[0][0].targets : undefined });
  });

  it("keeps the confirmed preview time when a background index still has no origin", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport();
    const timeBase = { numerator: 1, denominator: 1000 };
    const getIndex = vi.fn<FrontendTransport["getIndex"]>(async (request) => ({
      ...await mock.getIndex(request),
      status: "partial",
      indexing: true,
      origin_tick: null,
      time_base: timeBase,
      indexed_through: 0,
      frame_count: null,
      frames: [],
    }));
    const transport: FrontendTransport = {
      ...mock,
      mode: "live",
      getIndex,
      async requestPreview(request) {
        const result = await mock.requestPreview(request);
        return {
          ...result,
          origin_tick: "42",
          time_base: timeBase,
          frame: { ...result.frame, presentation_tick: "42", pts: "42" },
        };
      },
    };
    render(<App transport={transport} />);
    await openTheaterViaPicker(user);
    const clock = await screen.findByText("00:00:00.000", {}, { timeout: 3000 });
    const previousReads = getIndex.mock.calls.length;
    await waitFor(() => expect(getIndex.mock.calls.length).toBeGreaterThan(previousReads));
    expect(clock).toHaveTextContent("00:00:00.000");
  });

  it("opens media via self-drawn picker, switches video streams, steps gears without moving frame, and switches language", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: true });
    render(<App transport={mock} mockHandle={mock} />);

    // Confirm no native <select> or <input type="file">
    expect(document.querySelectorAll("select").length).toBe(0);
    expect(document.querySelectorAll('input[type="file"]').length).toBe(0);

    await openTheaterViaPicker(user);

    // Partial index shows unknown total
    expect(await screen.findByText(/未知 \(已索引至 2\)/)).toBeInTheDocument();

    // Switch gear W:2 does NOT move frame #1
    await user.keyboard("w");
    expect(screen.getByAltText("第 1 帧")).toBeInTheDocument();

    // Complete index via DevSimBar
    await user.click(screen.getByRole("button", { name: /模拟调试/ }));
    await user.click(screen.getByRole("button", { name: /完成索引/ }));
    expect(await screen.findByText(/索引完成/)).toBeInTheDocument();

    // Switch language to English and verify state persists
    await user.click(screen.getByRole("button", { name: "语言" }));
    expect(await screen.findByText(/Index Complete/)).toBeInTheDocument();
  });

  it("enforces preflight confirmation gates, clip remux vs re-encode, and task lifecycle", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });
    render(<App transport={mock} mockHandle={mock} />);

    await openTheaterViaPicker(user);

    // Still PNG requires pixel_conversion confirmation
    await user.click(screen.getByRole("button", { name: /执行导出预检/ }));
    const startBtn = await screen.findByRole("button", { name: /开始导出/ });
    expect(startBtn).toBeDisabled();
    expect(screen.getByText(/像素格式转换/)).toBeInTheDocument();

    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[checkboxes.length - 1]);
    expect(startBtn).toBeEnabled();
    await user.click(startBtn);

    expect((await screen.findAllByText(/fixture-task-1/)).length).toBeGreaterThanOrEqual(1);
    act(() => {
      mock.advanceTask("fixture-task-1"); // preflight
      mock.advanceTask("fixture-task-1"); // running
      mock.advanceTask("fixture-task-1"); // verifying
      mock.advanceTask("fixture-task-1"); // committing
    });
    expect(await screen.findByRole("button", { name: /正在写入，暂不可取消/ })).toBeDisabled();
    act(() => {
      mock.advanceTask("fixture-task-1"); // succeeded
    });
    expect(await screen.findByText(/模拟导出完成/)).toBeInTheDocument();

    // Switch to Clip mode + Frame Accurate -> shows "将重编码"
    await user.click(screen.getByRole("tab", { name: /视频截取/ }));
    await user.click(screen.getByRole("button", { name: /截取模式/ }));
    await user.click(screen.getByRole("option", { name: /Frame Accurate/ }));
    await user.click(screen.getByRole("button", { name: /执行导出预检/ }));
    expect((await screen.findAllByText("将重编码")).length).toBeGreaterThanOrEqual(2);
  });

  it("displays About dialog with KamiyaShizumi link and GPL-3.0-or-later", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport();
    render(<App transport={mock} mockHandle={mock} />);

    await user.click(screen.getByRole("button", { name: /关于/ }));
    const dialog = await screen.findByRole("dialog");
    const devLink = within(dialog).getByRole("link", { name: /KamiyaShizumi/ });
    expect(devLink).toHaveAttribute("href", "https://github.com/KamiyaShizumi");
    expect(within(dialog).getAllByText(/GPL-3\.0-or-later/).length).toBeGreaterThan(0);
  });

  it("provides live mapped-frame hints, I/O toast feedback, and MP4 separate-subtitle remux without re-encode", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });
    render(<App transport={mock} mockHandle={mock} />);

    await openTheaterViaPicker(user);

    // Live mapped-frame hint when typing time 0.250 in Still mode
    await user.click(screen.getByRole("tab", { name: "时间" }));
    const targetInput = screen.getByPlaceholderText("0.250");
    await user.clear(targetInput);
    await user.type(targetInput, "0.250");
    expect(await screen.findByText(/映射至第 3 帧 \(00:00:00\.250\)/)).toBeInTheDocument();

    // Mark In (I) triggers toast and switches to Clip mode
    await user.click(screen.getByRole("button", { name: /起点/ }));
    expect(await screen.findByText(/已设起点：第 1 帧/)).toBeInTheDocument();
    expect(await screen.findByText(/预计范围：#1 → #4，共 4 帧（含首尾）/)).toBeInTheDocument();

    // Switch container to MP4 -> blocked due to ASS subtitle
    await user.click(screen.getByRole("button", { name: /目标封装/ }));
    await user.click(screen.getByRole("option", { name: "MP4" }));
    await user.click(screen.getByRole("button", { name: /执行导出预检/ }));
    expect(await screen.findByText(/无法导出/)).toBeInTheDocument();

    // Set subtitle stream #2 to separate -> remux without re-encoding
    await user.click(screen.getByRole("button", { name: "Stream #2" }));
    await user.click(screen.getByRole("option", { name: "独立导出" }));
    await user.click(screen.getByRole("button", { name: /执行导出预检/ }));
    expect(await screen.findByText(/仅重新封装 \/ 不重编码/)).toBeInTheDocument();
    expect(screen.queryByText("将重编码")).not.toBeInTheDocument();
  });

  it("avoids defensive spec/dev jargon and U+00B7 separators while supporting frame_format_changed", () => {
    const zhText = JSON.stringify(zhCN);
    const enText = JSON.stringify(en);

    expect(zhText).not.toContain("\u00B7");
    expect(enText).not.toContain("\u00B7");
    for (const forbidden of ["SPEC §", "不可变", "高水位", "绝不烧录", "自绘路径选择器", "未注入真实编译元数据"]) {
      expect(zhText).not.toContain(forbidden);
    }
    for (const forbidden of ["SPEC §", "immutable", "high-water", "in-app path picker", "Not injected in mock"]) {
      expect(enText).not.toContain(forbidden);
    }

    expect(zhCN.formatNotice({ code: "frame_format_changed", details: {} }).title).toBe("画面格式发生变化");
    expect(en.formatNotice({ code: "frame_format_changed", details: {} }).title).toBe("Frame format changed");
    expect(zhCN.formatNotice({ code: "raw_layout_unsupported", details: {} }).title).toBe("暂不支持该原始像素布局");
    expect(en.formatNotice({ code: "raw_layout_unsupported", details: {} }).title).toBe("Raw pixel layout unsupported");
    expect(zhCN.simulatedBadge).toBe("模拟数据");
    expect(en.simulatedBadge).toBe("Simulated Data");
    expect(zhCN.planCard.willReencodeBanner).toBe("将重编码");
    expect(en.planCard.willReencodeBanner).toBe("Will re-encode");

    for (const code of [
      "output_name_too_long",
      "output_conflicts",
      "output_sequence_busy",
      "raw_dimensions_unknown",
      "raw_size_limit",
      "raw_verification_failed",
      "still_metadata_unavailable",
      "still_output_invalid",
      "task_retry_unavailable",
      "media_decode_reported_error",
      "frame_index_limit",
      "host_busy",
      "clip_profile_unsupported",
      "hdr_png_unavailable",
      "still_sdr_only",
      "still_hdr_png_base_layer",
      "still_dovi_sidecar",
    ]) {
      expect(zhCN.formatNotice({ code, details: {} }).title).not.toBe(code);
      expect(en.formatNotice({ code, details: {} }).title).not.toBe(code);
    }
  });

  it("resolves local_handle previews, releases stale handles, and paginates long index windows", async () => {
    const user = userEvent.setup();
    const pending = new Map<string, (result: PreviewResult) => void>();
    const baseMock = createMockTransport({ partialIndex: false });
    const released: string[] = [];
    const cancelled: string[] = [];
    const resolver = {
      resolve: (handle: string) => `blob:${handle}`,
      release: vi.fn((handle: string) => {
        released.push(handle);
      }),
    };

    const transport: FrontendTransport & { cancelPreview?: (req: { request_id: string }) => void } = {
      ...baseMock,
      mode: "live",
      cancelPreview(req) {
        cancelled.push(req.request_id);
      },
      requestPreview(request: PreviewRequest) {
        if (request.target.kind === "frame" && request.target.number === 1) {
          return baseMock.requestPreview(request).then((res) => ({
            ...res,
            image: { kind: "local_handle", handle: "h-frame-1" },
          }));
        }
        return new Promise<PreviewResult>((resolve) => {
          pending.set(request.request_id, resolve);
        });
      },
    };

    render(<App transport={transport} mockHandle={null} previewHandleResolver={resolver} indexPageSize={2} />);
    await openTheaterViaPicker(user);

    // Initial page 1 shows frames 1-2 of 4
    expect(await screen.findByText("第 1-2 帧")).toBeInTheDocument();
    expect(screen.getByAltText("第 1 帧")).toHaveAttribute("src", "blob:h-frame-1");

    // Step forward twice: req-2 (frame 2) delayed, req-3 (frame 3 on page 2) resolves first
    await user.click(screen.getByRole("button", { name: /\+1/ }));
    await user.click(screen.getByRole("button", { name: "下一页" }));
    expect(await screen.findByText("第 3-4 帧")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "第 3 帧" }));

    const keys = [...pending.keys()];
    expect(keys.length).toBe(2);
    const [reqOld, reqNew] = keys;
    const f3 = await baseMock.requestPreview({
      source: { source_id: "fixture-theater", revision: 1 },
      stream_index: 0,
      request_id: reqNew,
      target: { kind: "frame", number: 3 },
      quality: "fit",
    });
    const f2 = await baseMock.requestPreview({
      source: { source_id: "fixture-theater", revision: 1 },
      stream_index: 0,
      request_id: reqOld,
      target: { kind: "frame", number: 2 },
      quality: "fit",
    });

    await act(async () => {
      pending.get(reqNew)!({ ...f3, image: { kind: "local_handle", handle: "h-frame-3" } });
    });
    expect(await screen.findByAltText("第 3 帧")).toHaveAttribute("src", "blob:h-frame-3");
    expect(released).toContain("h-frame-1");

    // Late arrival of reqOld must be discarded AND its local_handle immediately released
    await act(async () => {
      pending.get(reqOld)!({ ...f2, image: { kind: "local_handle", handle: "h-frame-2-stale" } });
    });
    expect(screen.getByAltText("第 3 帧")).toHaveAttribute("src", "blob:h-frame-3");
    expect(released).toContain("h-frame-2-stale");
    expect(cancelled).toContain(reqOld);
  });

  it("supports Premiere-style quick frame grab, timeline ruler/zoom, Lightroom task sections, and compact switcher", async () => {
    const user = userEvent.setup();
    const mock = createMockTransport({ partialIndex: false });
    await mock.patchSettings(1, { output_directory: fixtureOutputDirectory, locale: "zh-CN" });
    render(<App transport={mock} mockHandle={mock} />);

    await openTheaterViaPicker(user);

    // Lightroom numbered task sections render in order
    expect(screen.getByText(zhCN.workspace.sectionTarget)).toBeInTheDocument();
    expect(screen.getByText(zhCN.workspace.sectionFormat)).toBeInTheDocument();
    expect(screen.getByText(zhCN.workspace.sectionDestination)).toBeInTheDocument();

    // FrameTimeline zoom controls and readout
    expect(screen.getByText("1.0×")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.timeline.zoomIn }));
    expect(screen.getByText("1.5×")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.timeline.zoomReset }));
    expect(screen.getByText("1.0×")).toBeInTheDocument();

    // Step to frame #2 and use Grab Frame button in TransportDeck
    await user.click(screen.getByRole("button", { name: /\+1/ }));
    expect(await screen.findByAltText("第 2 帧")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeClip }));
    await user.click(screen.getByRole("button", { name: zhCN.transport.grabCurrentFrame }));
    expect(await screen.findByText(zhCN.toasts.grabbedFrame("#2"))).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: zhCN.exportPanel.modeStill })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText(zhCN.exportPanel.targetInputLabel)).toHaveValue("2");

    // Preflight surfaces sticky inspector navigation bar
    await user.click(screen.getByRole("button", { name: new RegExp(zhCN.exportPanel.runPreflight) }));
    const inspectorNav = await screen.findByRole("navigation", { name: zhCN.panelExportTitle });
    expect(within(inspectorNav).getByRole("button", { name: zhCN.workspace.inspectorSettings })).toBeInTheDocument();
    expect(within(inspectorNav).getByRole("button", { name: new RegExp(zhCN.workspace.inspectorPlan) })).toBeInTheDocument();

    // TopBar compact switcher updates active pane state
    const previewSwitch = screen.getByRole("button", { name: zhCN.workspace.preview });
    const exportSwitch = screen.getByRole("button", { name: zhCN.workspace.export });
    expect(exportSwitch).toHaveAttribute("data-active", "true");
    await user.click(previewSwitch);
    expect(previewSwitch).toHaveAttribute("data-active", "true");
    expect(exportSwitch).toHaveAttribute("data-active", "false");
  });
});
