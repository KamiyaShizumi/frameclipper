// SPDX-License-Identifier: GPL-3.0-or-later

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMockTransport, fixtureOutputDirectory } from "@mock";
import { App } from "../App.tsx";
import type { FrontendTransport, PreviewRequest, PreviewResult } from "../core/contract.ts";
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
  it("distinguishes HDR PNG, RPU files, and Profile 7 clip limits before preflight", async () => {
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
          streams: result.streams.map((stream) => stream.index !== 0 ? stream : {
            ...stream,
            codec: "hevc",
            details: {
              ...stream.details,
              color_transfer: "smpte2084",
              side_data_list: [{ dv_profile: 7, rpu_present_flag: 1 }],
            },
          }),
        };
      },
    };
    render(<App transport={transport} />);
    await openTheaterViaPicker(user);

    expect(await screen.findByText(zhCN.exportPanel.hdrPngHint)).toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.rpuHint)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.exportPanel.stillMode }));
    await user.click(screen.getByRole("option", { name: zhCN.exportPanel.nativePixelsMode }));
    expect(screen.queryByText(zhCN.exportPanel.hdrPngHint)).not.toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.rpuHint)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeClip }));
    expect(screen.getByText(zhCN.exportPanel.clipProfile7Hint)).toBeInTheDocument();
    expect(screen.queryByText(zhCN.exportPanel.clipScope)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: zhCN.mediaSummary.activeVideoStream }));
    await user.click(screen.getByRole("option", { name: /Alternate camera/ }));
    expect(screen.queryByText(zhCN.exportPanel.clipProfile7Hint)).not.toBeInTheDocument();
    expect(screen.getByText(zhCN.exportPanel.clipDolbyHint)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: zhCN.exportPanel.modeStill }));
    expect(screen.queryByText(zhCN.exportPanel.rpuHint)).not.toBeInTheDocument();
    expect(planExport).not.toHaveBeenCalled();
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
});
