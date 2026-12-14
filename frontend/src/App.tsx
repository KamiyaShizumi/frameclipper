// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createMockTransport, type MockTransport } from "@mock";
import { AboutDialog } from "./components/AboutDialog.tsx";
import { ClipboardDialog } from "./components/ClipboardDialog.tsx";
import { DevSimBar } from "./components/DevSimBar.tsx";
import { ExportPanel, type ExportFormState } from "./components/ExportPanel.tsx";
import { ExportPlanCard } from "./components/ExportPlanCard.tsx";
import { FrameTimeline } from "./components/FrameTimeline.tsx";
import { TimeTimeline } from "./components/TimeTimeline.tsx";
import { JumpToDialog } from "./components/JumpToDialog.tsx";
import { MediaSummaryBar } from "./components/MediaSummaryBar.tsx";
import { PathPickerDialog } from "./components/PathPickerDialog.tsx";
import { PreviewViewport } from "./components/PreviewViewport.tsx";
import { SettingsDialog } from "./components/SettingsDialog.tsx";
import { TaskLogDialog } from "./components/TaskLogDialog.tsx";
import { TaskQueuePanel } from "./components/TaskQueuePanel.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { TransportDeck } from "./components/TransportDeck.tsx";
import { FcButton } from "./components/ui/index.ts";
import type {
  CancelPreviewRequest,
  DesktopFrontendTransport,
  ExportPlan,
  ExportRequest,
  FrameAddress,
  IndexPage,
  Locale,
  MediaOperationOptions,
  MediaProgress,
  MediaSource,
  Notice,
  PreviewGuard,
  PreviewAddress,
  PreviewHandleResolver,
  PreviewResult,
  Settings,
  StepGear,
  TaskRecord,
} from "./core/contract.ts";
import {
  evaluateClipAvailability,
  evaluateLiveClipAudioIssues,
  evaluateStillAvailability,
  hasCompleteIndex,
  indexMatchesStream,
  supportsNativeStillLayout,
  toUiError,
  type UiError,
} from "./core/exportCapabilities.ts";
import { DEFAULT_INDEX_PAGE_SIZE, isFrameLoadedInPage, pageStartForFrame } from "./core/indexStore.ts";
import { formatShortcutLabel, GEAR_SHORTCUT_MAP, isEditableOrComposing, matchShortcutAction, resolveShortcuts } from "./core/shortcuts.ts";
import {
  defaultPreviewHandleResolver,
  mergeTaskSnapshot,
  resolvePreviewImageUrl,
  shouldAcceptPreview,
} from "./core/state.ts";
import { loadSplitRatio, loadTimelineView, saveSplitRatio } from "./core/storage.ts";
import { expandIntervalTargets, parseAddressToken, parseBatchTargets, parseTimeToNanoseconds } from "./core/time.ts";
import { I18nContext, getDictionary } from "./i18n/index.tsx";

const INITIAL_SETTINGS: Settings = {
  revision: 1,
  locale: "zh-CN",
  output_directory: null,
  precision: "ms",
  validation: "default",
  shortcuts: {},
};

function initialForm(defaultValidation: "default" | "deep"): ExportFormState {
  return {
    kind: "still",
    targetMode: "single",
    addressKind: "frame",
    singleTarget: "1",
    batchTargets: "1, 0.100, 2",
    intervalStart: "1",
    intervalEnd: "4",
    intervalStep: "1",
    stillMode: "lossless_image",
    stillFormat: "png",
    allowDuplicates: false,
    clipMode: "stream_copy",
    clipStart: "2",
    clipEnd: "4",
    container: "mkv",
    encoder: null,
    streamSelections: {},
    outputDirOverride: null,
    validation: defaultValidation,
  };
}

export interface AppProps {
  transport?: DesktopFrontendTransport;
  mockHandle?: MockTransport | null;
  previewHandleResolver?: PreviewHandleResolver;
  indexPageSize?: number;
  ownsTransport?: boolean;
}

function revealPanel(id: string) {
  const target = document.getElementById(id);
  if (!target || document.querySelector('[role="dialog"]')) return;
  target.focus({ preventScroll: true });
  target.scrollIntoView?.({ block: "start" });
}

export function App({
  transport: injectedTransport,
  mockHandle: injectedMock,
  previewHandleResolver = defaultPreviewHandleResolver,
  indexPageSize = DEFAULT_INDEX_PAGE_SIZE,
  ownsTransport = false,
}: AppProps) {
  const latencyRef = useRef(0);
  const [partialIndexSim, setPartialIndexSim] = useState(false);

  const defaultMockRef = useRef<MockTransport | null>(null);
  if (!injectedTransport && !defaultMockRef.current) {
    defaultMockRef.current = createMockTransport({
      partialIndex: false,
      delayPreview: async () => {
        if (latencyRef.current > 0) {
          await new Promise((r) => setTimeout(r, latencyRef.current));
        }
      },
    });
  }

  const [transport, setTransport] = useState<DesktopFrontendTransport>(
    () => injectedTransport ?? defaultMockRef.current!,
  );
  const mockControl: MockTransport | null =
    injectedMock !== undefined
      ? injectedMock
      : transport.mode === "mock"
        ? (transport as MockTransport)
        : null;

  const [settings, setSettings] = useState<Settings>(INITIAL_SETTINGS);
  const t = useMemo(() => getDictionary(settings.locale), [settings.locale]);

  const [media, setMedia] = useState<MediaSource | null>(null);
  const [activeStreamIndex, setActiveStreamIndex] = useState<number | null>(null);
  const [indexPage, setIndexPage] = useState<IndexPage | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewQuality, setPreviewQuality] = useState<"fit" | "original">("fit");
  const [previewAudioStream, setPreviewAudioStream] = useState<string>("");
  const [previewSubtitles, setPreviewSubtitles] = useState(false);
  const [statusWarning, setStatusWarning] = useState<string | null>(null);
  const [mediaOperation, setMediaOperation] = useState<(MediaProgress & { filename: string }) | null>(null);
  const [seekProgress, setSeekProgress] = useState<MediaProgress | null>(null);
  const [seekRetry, setSeekRetry] = useState<{ target: PreviewAddress; wider: boolean } | null>(null);

  const [stepGear, setStepGear] = useState<StepGear>(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [timelineZoom, setTimelineZoom] = useState(1);

  const [form, setForm] = useState<ExportFormState>(() => ({
    ...initialForm("default"),
    ...(transport.mode === "live" ? { batchTargets: "", clipStart: "1", clipEnd: "" } : {}),
  }));
  const [plan, setPlan] = useState<ExportPlan | null>(null);
  const [planStale, setPlanStale] = useState<"changed" | "used" | null>(null);
  const [acceptedConfirmations, setAcceptedConfirmations] = useState<Record<string, boolean>>({});
  const [preflightError, setPreflightError] = useState<UiError | null>(null);
  const [exportError, setExportError] = useState<UiError | null>(null);
  const [checkingExport, setCheckingExport] = useState(false);
  const preflightOperation = useRef<AbortController | null>(null);
  const [startingFullIndex, setStartingFullIndex] = useState(false);
  const fullIndexStart = useRef<number | null>(null);

  const [tasks, setTasks] = useState<Record<string, TaskRecord>>({});
  const [compactPane, setCompactPane] = useState<"preview" | "export">("preview");
  const [splitRatio, setSplitRatio] = useState(() => loadSplitRatio());
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Dialogs
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    mode: "open_file" | "select_directory";
    target: "open_media" | "export_override" | "settings_default";
  }>({ open: false, mode: "open_file", target: "open_media" });
  const [jumpOpen, setJumpOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [devSimOpen, setDevSimOpen] = useState(false);
  const [previewLatencyMs, setPreviewLatencyMs] = useState(0);

  const previewGuardRef = useRef<PreviewGuard | null>(null);
  const mediaOperationRef = useRef<AbortController | null>(null);
  const mediaGeneration = useRef(0);
  const inFlightPreviewRef = useRef<CancelPreviewRequest | null>(null);
  const relativeStepRef = useRef<{ request_id: string; offset: number } | null>(null);
  const activeLocalHandleRef = useRef<string | null>(null);
  const reqSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const cancelInFlightPreview = useCallback(() => {
    const pending = inFlightPreviewRef.current;
    if (pending) {
      inFlightPreviewRef.current = null;
      transport.cancelPreview?.(pending);
    }
  }, [transport]);

  useEffect(() => {
    if (transport.mode !== "live") return;
    const running = Object.values(tasks).filter(({ snapshot }) =>
      ["queued", "preflight", "running", "verifying", "committing"].includes(snapshot.phase));
    if (!running.length) return;
    let active = true;
    const timer = window.setInterval(() => {
      void Promise.allSettled(running.map(({ snapshot }) => transport.getTask(snapshot.task_id)))
        .then((results) => {
          if (!active) return;
          setTasks((previous) => results.reduce(
            (state, reply) => reply.status === "fulfilled" ? mergeTaskSnapshot(state, reply.value) : state,
            previous,
          ));
        });
    }, 400);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [tasks, transport]);

  const releaseActiveLocalHandle = useCallback(() => {
    const current = activeLocalHandleRef.current;
    if (current) {
      previewHandleResolver.release?.(current);
      activeLocalHandleRef.current = null;
    }
  }, [previewHandleResolver]);

  useEffect(() => {
    return () => {
      mediaOperationRef.current?.abort();
      cancelInFlightPreview();
      releaseActiveLocalHandle();
      if (ownsTransport) {
        transport.dispose?.();
      }
    };
  }, [cancelInFlightPreview, ownsTransport, releaseActiveLocalHandle, transport]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const formatErrorNotice = useCallback(
    (err: unknown): string => {
      const n = err as Partial<Notice>;
      if (n && typeof n.code === "string") {
        const loc = t.formatNotice({ code: n.code, details: n.details ?? {} });
        return `${loc.title}: ${loc.description}`;
      }
      return err instanceof Error ? err.message : String(err);
    },
    [t],
  );

  // Initial settings + task subscription
  useEffect(() => {
    let active = true;
    void transport.getSettings().then((s) => {
      if (active) {
        setSettings(s);
        setForm((prev) => ({ ...prev, validation: s.validation }));
      }
    });
    const unsubscribe = transport.subscribeToTasks((snapshot) => {
      setTasks((prev) => mergeTaskSnapshot(prev, snapshot));
    });
    void transport.listTasks?.().then((snapshots) => {
      if (active) setTasks((previous) => snapshots.reduce(mergeTaskSnapshot, previous));
    }).catch(() => {});
    return () => {
      active = false;
      unsubscribe();
    };
  }, [transport]);

  const patchSettingsSafe = useCallback(
    async (patch: Partial<Omit<Settings, "revision">>) => {
      try {
        const updated = await transport.patchSettings(settings.revision, patch);
        setSettings(updated);
        return updated;
      } catch (err) {
        const n = err as Partial<Notice>;
        if (n?.code === "settings_stale" || n?.code === "settings_conflict") {
          const latest = await transport.getSettings();
          const updated = await transport.patchSettings(latest.revision, patch);
          setSettings(updated);
          return updated;
        }
        return null;
      }
    },
    [settings.revision, transport],
  );

  const requestFramePreview = useCallback(
    async (
      source: MediaSource,
      streamIndex: number,
      target: PreviewAddress,
      quality: "fit" | "original",
      wider = false,
    ): Promise<string | null> => {
      cancelInFlightPreview();
      if (target.kind !== "relative") relativeStepRef.current = null;
      const request_id = `req-${++reqSeqRef.current}`;
      const guard: PreviewGuard = {
        request_id,
        source_id: source.source.source_id,
        revision: source.source.revision,
        stream_index: streamIndex,
      };
      previewGuardRef.current = guard;
      inFlightPreviewRef.current = {
        request_id,
        source: source.source,
        stream_index: streamIndex,
      };
      setStatusWarning(null);
      setSeekRetry(null);
      if (transport.mode === "live") setSeekProgress({ phase: "seeking", frames: 0, percent: null });
      try {
        const result = await transport.requestPreview({
          source: source.source,
          stream_index: streamIndex,
          request_id,
          target,
          quality,
          ...(wider ? { wider } : {}),
        }, { onProgress: ({ frames, percent }) => {
          if (previewGuardRef.current?.request_id === request_id) setSeekProgress({ phase: "seeking", frames, percent });
        } });
        if (inFlightPreviewRef.current?.request_id === request_id) {
          inFlightPreviewRef.current = null;
        }
        if (!shouldAcceptPreview(previewGuardRef.current, result)) {
          if (result.image?.kind === "local_handle") {
            previewHandleResolver.release?.(result.image.handle);
          }
          return null;
        }
        const nextHandle = result.image?.kind === "local_handle" ? result.image.handle : null;
        if (activeLocalHandleRef.current && activeLocalHandleRef.current !== nextHandle) {
          previewHandleResolver.release?.(activeLocalHandleRef.current);
        }
        activeLocalHandleRef.current = nextHandle;
        if (result.origin_tick !== undefined) {
          setIndexPage((previous) => previous?.source.source_id === result.source.source_id &&
              previous.stream_index === result.stream_index
            ? { ...previous, origin_tick: result.origin_tick ?? previous.origin_tick,
                time_base: result.time_base ?? previous.time_base }
            : previous);
        }
        setPreview(result);
        return null;
      } catch (err) {
        if (inFlightPreviewRef.current?.request_id === request_id) {
          inFlightPreviewRef.current = null;
        }
        const code = (err as Partial<Notice>)?.code;
        if (code === "preview_cancelled" || code === "cancelled") {
          return null;
        }
        const msg = formatErrorNotice(err);
        if (previewGuardRef.current?.request_id === request_id) {
          setStatusWarning(msg);
          if (code === "index_seek_unconfirmed") {
            setSeekRetry({ target, wider });
            setJumpOpen(false);
          }
        }
        return msg;
      } finally {
        if (previewGuardRef.current?.request_id === request_id) {
          setSeekProgress(null);
          relativeStepRef.current = null;
        }
      }
    },
    [cancelInFlightPreview, formatErrorNotice, previewHandleResolver, transport],
  );

  const loadIndexPage = useCallback(
    async (source: MediaSource, streamIndex: number, first: number, options?: MediaOperationOptions) => {
      const generation = mediaGeneration.current;
      const page = await transport.getIndex({
        source: source.source,
        stream_index: streamIndex,
        first,
        limit: indexPageSize,
      }, options);
      if (generation === mediaGeneration.current && !options?.signal?.aborted) setIndexPage(page);
      return page;
    },
    [indexPageSize, transport],
  );

  const ensureFramePageLoaded = useCallback(
    async (source: MediaSource, streamIndex: number, frameNumber: number, current: IndexPage | null) => {
      if (isFrameLoadedInPage(current, frameNumber)) return current;
      const first = pageStartForFrame(frameNumber, indexPageSize);
      return loadIndexPage(source, streamIndex, first);
    },
    [indexPageSize, loadIndexPage],
  );

  const loadStreamIndexAndFirstFrame = useCallback(
    async (source: MediaSource, streamIndex: number, quality: "fit" | "original", options: MediaOperationOptions) => {
      options.onProgress?.({ phase: "indexing", frames: 0, percent: null });
      const stream = { source: source.source, stream_index: streamIndex };
      const stopIndex = () => { void transport.cancelIndex?.(stream).catch(() => {}); };
      options.signal?.addEventListener("abort", stopIndex, { once: true });
      const showFirst = () => {
        options.onProgress?.({ phase: "preview", frames: 0, percent: null });
        return requestFramePreview(source, streamIndex, { kind: "frame", number: 1 }, quality);
      };
      try {
        const started = performance.now();
        let tryEarlyPreview = transport.mode === "live";
        let page = await loadIndexPage(source, streamIndex, 1, options);
        while (page.indexing && !page.frames.length && !options.signal?.aborted) {
          const elapsed = performance.now() - started;
          if (tryEarlyPreview && elapsed >= 750) {
            tryEarlyPreview = false;
            if (!await showFirst() || options.signal?.aborted) return;
            options.onProgress?.({ phase: "indexing", frames: 0, percent: null });
          }
          if (elapsed >= 120_000) {
            stopIndex();
            throw { code: "rpc_timeout", details: { method: "getIndex" } };
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (options.signal?.aborted) return;
          page = await loadIndexPage(source, streamIndex, 1, options);
        }
        if (options.signal?.aborted || (!page.on_demand && !page.frames.length)) return;
        await showFirst();
      } finally {
        options.signal?.removeEventListener("abort", stopIndex);
      }
    },
    [loadIndexPage, requestFramePreview, transport],
  );

  const cancelMediaOperation = useCallback(() => {
    mediaOperationRef.current?.abort();
    mediaOperationRef.current = null;
    previewGuardRef.current = null;
    cancelInFlightPreview();
    setMediaOperation(null);
    setSeekProgress(null);
    relativeStepRef.current = null;
  }, [cancelInFlightPreview]);

  const runMediaOperation = useCallback(async (
    path: string,
    phase: MediaProgress["phase"],
    action: (options: MediaOperationOptions) => Promise<void>,
  ) => {
    preflightOperation.current?.abort();
    cancelMediaOperation();
    const operation = new AbortController();
    mediaOperationRef.current = operation;
    mediaGeneration.current += 1;
    fullIndexStart.current = null;
    setStartingFullIndex(false);
    setIsPlaying(false);
    setStatusWarning(null);
    setIndexPage(null);
    setPreview(null);
    releaseActiveLocalHandle();
    const filename = path.split(/[\\/]/).at(-1) || path;
    const onProgress = (progress: MediaProgress) => {
      if (!operation.signal.aborted) setMediaOperation({ filename, ...progress });
    };
    onProgress({ phase, frames: 0, percent: null });
    try {
      await action({ signal: operation.signal, onProgress });
    } catch (error) {
      if (!operation.signal.aborted) setStatusWarning(formatErrorNotice(error));
    } finally {
      if (mediaOperationRef.current === operation) {
        mediaOperationRef.current = null;
        setMediaOperation(null);
      }
    }
  }, [cancelMediaOperation, formatErrorNotice, releaseActiveLocalHandle]);

  const handleOpenMedia = useCallback(
    (path: string) => runMediaOperation(path, "probing", async (options) => {
      setMedia(null);
      setActiveStreamIndex(null);
      setPreflightError(null);
      setExportError(null);
      const opened = await transport.openMedia(path, options);
      if (options.signal?.aborted) return;
      const firstVideo = opened.streams.find((s) => s.kind === "video");
      const firstAudio = opened.streams.find((s) => s.kind === "audio");
      setMedia(opened);
      if (transport.mode === "live") setForm((prev) => ({ ...prev, streamSelections: {} }));
      setPreviewAudioStream(firstAudio ? String(firstAudio.index) : "");
      setTimelineZoom(loadTimelineView(opened).zoom);
      if (plan) setPlanStale("changed");
      if (firstVideo) {
        setActiveStreamIndex(firstVideo.index);
        await loadStreamIndexAndFirstFrame(opened, firstVideo.index, previewQuality, options);
      } else {
        setStatusWarning(t.mediaOpen.noVideo);
      }
    }),
    [loadStreamIndexAndFirstFrame, plan, previewQuality, runMediaOperation, t.mediaOpen.noVideo, transport],
  );

  const handleSelectVideoStream = useCallback(
    async (streamIndex: number) => {
      if (!media) return;
      await runMediaOperation(media.identity.path, "indexing", async (options) => {
        setActiveStreamIndex(streamIndex);
        setPreflightError(null);
        setExportError(null);
        setPlanStale("changed");
        await loadStreamIndexAndFirstFrame(media, streamIndex, previewQuality, options);
      });
    },
    [loadStreamIndexAndFirstFrame, media, previewQuality, runMediaOperation],
  );

  const indexingInBackground = indexPage?.indexing === true && mediaOperation === null;
  const currentIndexStart = indexPage?.frames[0]?.number ?? 1;
  const shownIndexFrames = indexPage?.frames.length ?? 0;
  useEffect(() => {
    if (!indexingInBackground || !media || activeStreamIndex === null) return;
    const controller = new AbortController();
    const generation = mediaGeneration.current;
    const stream = { source: media.source, stream_index: activeStreamIndex };
    let timer: ReturnType<typeof setTimeout>;
    const update = async () => {
      try {
        const summary = await transport.getIndex({ ...stream, first: 1, limit: 1 }, { signal: controller.signal });
        if (controller.signal.aborted || mediaGeneration.current !== generation) return;
        const available = Math.min(indexPageSize, Math.max(0, summary.indexed_through - currentIndexStart + 1));
        if (!summary.indexing || available > shownIndexFrames) {
          const page = await transport.getIndex(
            { ...stream, first: currentIndexStart, limit: indexPageSize }, { signal: controller.signal },
          );
          if (controller.signal.aborted || mediaGeneration.current !== generation) return;
          setIndexPage((current) => (current?.frames[0]?.number ?? 1) === currentIndexStart ? page : current);
        } else {
          setIndexPage((current) => current ? { ...summary, frames: current.frames } : current);
        }
        if (summary.indexing) timer = setTimeout(update, 950);
      } catch (error) {
        if (!controller.signal.aborted && mediaGeneration.current === generation) {
          setIndexPage((current) => current ? { ...current, indexing: false } : current);
          setStatusWarning(formatErrorNotice(error));
        }
      }
    };
    timer = setTimeout(update, 550);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeStreamIndex, currentIndexStart, formatErrorNotice, indexPageSize, indexingInBackground,
    media, shownIndexFrames, transport]);

  const currentFrameNumber = preview?.frame.number ?? null;
  const demandNavigation = indexPage?.on_demand === true || preview?.frame.number === null
    || (indexPage?.status === "partial" && indexPage.indexed_through === 0);

  const handleStep = useCallback(
    async (delta: number) => {
      if (!media || activeStreamIndex === null || !indexPage || !preview) return;
      setIsPlaying(false);
      if (demandNavigation) {
        const queued = relativeStepRef.current;
        const offset = Math.max(-120, Math.min(120, (queued?.request_id === preview.request_id ? queued.offset : 0) + delta));
        relativeStepRef.current = { request_id: preview.request_id, offset };
        await requestFramePreview(media, activeStreamIndex, { kind: "relative", request_id: preview.request_id, offset }, previewQuality);
        return;
      }
      if (currentFrameNumber === null) return;
      const maxFrame = indexPage.indexed_through;
      const targetNum = Math.max(1, Math.min(maxFrame, currentFrameNumber + delta));
      await ensureFramePageLoaded(media, activeStreamIndex, targetNum, indexPage);
      await requestFramePreview(media, activeStreamIndex, { kind: "frame", number: targetNum }, previewQuality);
    },
    [activeStreamIndex, currentFrameNumber, demandNavigation, ensureFramePageLoaded, indexPage, media, preview, previewQuality, requestFramePreview],
  );

  const handleJumpFirst = useCallback(async () => {
    if (!media || activeStreamIndex === null) return;
    setIsPlaying(false);
    if (!indexPage?.on_demand) await ensureFramePageLoaded(media, activeStreamIndex, 1, indexPage);
    await requestFramePreview(media, activeStreamIndex, { kind: "frame", number: 1 }, previewQuality);
  }, [activeStreamIndex, ensureFramePageLoaded, indexPage, media, previewQuality, requestFramePreview]);

  const handleJumpLast = useCallback(async () => {
    if (!media || activeStreamIndex === null || !indexPage) return;
    setIsPlaying(false);
    if (indexPage.on_demand) {
      await requestFramePreview(media, activeStreamIndex, { kind: "last" }, previewQuality);
      return;
    }
    if (indexPage.status === "partial" || indexPage.frame_count === null) {
      setStatusWarning(
        formatErrorNotice({ code: "index_incomplete", details: { indexed_through: indexPage.indexed_through } }),
      );
      return;
    }
    await ensureFramePageLoaded(media, activeStreamIndex, indexPage.frame_count, indexPage);
    await requestFramePreview(
      media,
      activeStreamIndex,
      { kind: "frame", number: indexPage.frame_count },
      previewQuality,
    );
  }, [activeStreamIndex, ensureFramePageLoaded, formatErrorNotice, indexPage, media, previewQuality, requestFramePreview]);

  const seekByTime = useCallback((seconds: string) => {
    if (!media || activeStreamIndex === null) return;
    setIsPlaying(false);
    void requestFramePreview(media, activeStreamIndex, { kind: "time", text: seconds }, previewQuality);
  }, [activeStreamIndex, media, previewQuality, requestFramePreview]);

  // Playback loop (steps through indexed frames using their duration)
  useEffect(() => {
    if (!isPlaying || !media || activeStreamIndex === null || !indexPage || !preview) {
      return;
    }
    if (demandNavigation) {
      if (preview.end_of_stream) {
        setIsPlaying(false);
        return;
      }
      const timer = window.setTimeout(() => {
        void requestFramePreview(media, activeStreamIndex,
          { kind: "relative", request_id: preview.request_id, offset: 1 }, previewQuality).then((error) => {
            if (error) setIsPlaying(false);
          });
      }, 150);
      return () => window.clearTimeout(timer);
    }
    if (currentFrameNumber === null) return;
    if (currentFrameNumber >= indexPage.indexed_through) {
      setIsPlaying(false);
      return;
    }
    const nextFrame = currentFrameNumber + 1;
    const timer = window.setTimeout(() => {
      void ensureFramePageLoaded(media, activeStreamIndex, nextFrame, indexPage).then(() =>
        requestFramePreview(media, activeStreamIndex, { kind: "frame", number: nextFrame }, previewQuality),
      );
    }, 150);
    return () => window.clearTimeout(timer);
  }, [activeStreamIndex, currentFrameNumber, demandNavigation, ensureFramePageLoaded, indexPage, isPlaying, media, preview, previewQuality, requestFramePreview]);

  const activeVideoStream = useMemo(
    () => media?.streams.find((stream) => stream.index === activeStreamIndex),
    [activeStreamIndex, media],
  );
  const liveClipAvailability = useMemo(
    () => evaluateClipAvailability(media, activeVideoStream, indexPage, transport.mode === "live"),
    [activeVideoStream, indexPage, media, transport.mode],
  );
  const livePreflightBlocked = useMemo(() => {
    if (transport.mode !== "live") return false;
    if (form.kind === "still") {
      return Boolean(
        evaluateStillAvailability(activeVideoStream, form.stillMode, form.stillFormat, true)
          .selectedFormatBlockedReason,
      );
    }
    const audioIssues = evaluateLiveClipAudioIssues(media, form.streamSelections, true);
    return (
      Boolean(liveClipAvailability?.blocksPreflight) ||
      audioIssues.unsupportedRetained ||
      audioIssues.multipleRetained
    );
  }, [activeVideoStream, form.kind, form.stillFormat, form.stillMode, form.streamSelections, liveClipAvailability, media, transport.mode]);

  const handleRunPreflight = useCallback(async () => {
    if (!media || activeStreamIndex === null || preflightOperation.current || livePreflightBlocked) return;
    const operation = new AbortController();
    preflightOperation.current = operation;
    const generation = mediaGeneration.current;
    setCheckingExport(true);
    setPlan(null);
    setPreflightError(null);
    setExportError(null);

    try {
      let request: ExportRequest;
      const base = {
        source: media.source,
        stream_index: activeStreamIndex,
        output_directory: form.outputDirOverride ?? settings.output_directory,
        validation: form.validation,
      };

      if (form.kind === "still") {
        let targets: FrameAddress[] = [];
        if (form.targetMode === "single") {
          const parsed = parseAddressToken(form.singleTarget, form.addressKind);
          if (!parsed.address) {
            setPreflightError({ notice: { code: parsed.errorCode ?? "invalid_target", details: {} } });
            return;
          }
          targets = [parsed.address];
        } else if (form.targetMode === "batch") {
          const parsed = parseBatchTargets(form.batchTargets, form.addressKind);
          if (parsed.errorCode) {
            setPreflightError({ notice: { code: parsed.errorCode, details: {} } });
            return;
          }
          targets = parsed.targets;
        } else {
          const expanded = expandIntervalTargets(
            form.intervalStart,
            form.intervalEnd,
            form.addressKind,
            form.intervalStep,
            indexPage,
          );
          if (expanded.errorCode) {
            setPreflightError({ notice: { code: expanded.errorCode, details: {} } });
            return;
          }
          targets = expanded.targets;
        }
        request = {
          ...base,
          kind: "still",
          mode: form.stillMode,
          format: form.stillFormat,
          targets,
          allow_duplicates: form.allowDuplicates,
        };
      } else {
        const firstParsed = parseAddressToken(form.clipStart, form.addressKind);
        const lastParsed = parseAddressToken(form.clipEnd, form.addressKind);
        if (!firstParsed.address) {
          setPreflightError({ notice: { code: firstParsed.errorCode ?? "invalid_target", details: {} } });
          return;
        }
        if (!lastParsed.address) {
          setPreflightError({ notice: { code: lastParsed.errorCode ?? "invalid_target", details: {} } });
          return;
        }
        const selections = transport.mode === "live"
          ? media.streams.filter((stream) => stream.index !== activeStreamIndex).map((stream) => ({
              stream_index: stream.index,
              action: form.streamSelections[stream.index] ?? "exclude",
            }))
          : Object.entries(form.streamSelections).map(([idx, action]) => ({
              stream_index: Number(idx),
              action,
            }));
        request = {
          ...base,
          kind: "clip",
          validation: transport.mode === "live" ? "deep" : base.validation,
          mode: transport.mode === "live" ? "stream_copy" : form.clipMode,
          container: transport.mode === "live" ? "source" : form.container,
          encoder: transport.mode === "live" ? null : form.encoder,
          first: firstParsed.address,
          last: lastParsed.address,
          streams: selections,
        };
      }

      const nextPlan = await transport.planExport(request, { signal: operation.signal });
      if (operation.signal.aborted || mediaGeneration.current !== generation) return;
      setPlan(nextPlan);
      setPlanStale(null);
      setAcceptedConfirmations({});
    } catch (err) {
      if (!operation.signal.aborted && mediaGeneration.current === generation) {
        const error = toUiError(err);
        setPreflightError(error);
        if ("notice" in error && error.notice.code === "clip_full_index_required") {
          setIndexPage((page) => page && hasCompleteIndex(page) &&
            indexMatchesStream(page, media.source, activeStreamIndex)
            ? { ...page, status: "partial", frame_count: null }
            : page);
        }
      }
    } finally {
      if (preflightOperation.current === operation) {
        preflightOperation.current = null;
        setCheckingExport(false);
      }
    }
  }, [activeStreamIndex, form, indexPage, livePreflightBlocked, media, settings.output_directory, transport]);

  const handleStartExport = useCallback(async () => {
    if (!plan) return;
    setExportError(null);
    try {
      const acceptedIds = plan.confirmations
        .filter((c) => acceptedConfirmations[c.confirmation_id])
        .map((c) => c.confirmation_id);
      const snapshot = await transport.startExport({
        plan_id: plan.plan_id,
        revision: plan.revision,
        accepted_confirmation_ids: acceptedIds,
      });
      setTasks((prev) => {
        const merged = mergeTaskSnapshot(prev, snapshot);
        if (merged[snapshot.task_id]) {
          merged[snapshot.task_id] = {
            ...merged[snapshot.task_id],
            plan,
            sourcePath: media?.identity.path ?? null,
          };
        }
        return merged;
      });
      showToast(t.toasts.taskStarted(snapshot.task_id));
      if (transport.mode === "live") setPlanStale("used");
    } catch (err) {
      setExportError(toUiError(err));
    }
  }, [acceptedConfirmations, media?.identity.path, plan, showToast, t.toasts, transport]);

  const handleRetryTask = useCallback(
    async (taskId: string) => {
      try {
        const nextPlan = await transport.retryTask(taskId);
        setPlan(nextPlan);
        setPlanStale(null);
        setAcceptedConfirmations({});
        setExportError(null);
      } catch (err) {
        setExportError(toUiError(err));
      }
    },
    [transport],
  );

  // Global Keyboard Shortcuts (SPEC §3.3)
  const bindings = useMemo(() => resolveShortcuts(settings.shortcuts), [settings.shortcuts]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableOrComposing(event)) return;
      if (event.key === " " && (event.target as HTMLElement | null)?.closest?.("button")) return;
      if (pickerState.open || jumpOpen || settingsOpen || aboutOpen || clipboardOpen || inspectedTaskId) {
        return;
      }

      if (mediaOperationRef.current && event.key === "Escape") {
        event.preventDefault();
        cancelMediaOperation();
        return;
      }
      const action = matchShortcutAction(event, bindings);
      if (!action) return;
      if (mediaOperationRef.current && action !== "open_file") return;
      event.preventDefault();

      switch (action) {
        case "step_1":
        case "step_2":
        case "step_4":
        case "step_8":
        case "step_12":
        case "step_24":
        case "step_30": {
          const gear = (Object.entries(GEAR_SHORTCUT_MAP).find(([, act]) => act === action)?.[0] ?? "1");
          setStepGear(Number(gear) as StepGear);
          break;
        }
        case "step_prev":
          void handleStep(-stepGear);
          break;
        case "step_next":
          void handleStep(stepGear);
          break;
        case "play_pause":
          setIsPlaying((p) => !p);
          break;
        case "jump_first":
          void handleJumpFirst();
          break;
        case "jump_last":
          void handleJumpLast();
          break;
        case "mark_in":
          if (currentFrameNumber !== null) {
            preflightOperation.current?.abort();
            setForm((prev) => ({
              ...prev,
              kind: "clip",
              addressKind: "frame",
              clipStart: String(currentFrameNumber),
            }));
            if (plan) setPlanStale("changed");
            showToast(t.toasts.markedIn(currentFrameNumber));
          }
          break;
        case "mark_out":
          if (currentFrameNumber !== null) {
            preflightOperation.current?.abort();
            setForm((prev) => ({
              ...prev,
              kind: "clip",
              addressKind: "frame",
              clipEnd: String(currentFrameNumber),
            }));
            if (plan) setPlanStale("changed");
            showToast(t.toasts.markedOut(currentFrameNumber));
          }
          break;
        case "jump_dialog":
          if (media) setJumpOpen(true);
          break;
        case "preflight":
          if (media) {
            setIsFullscreen(false);
            if (livePreflightBlocked) navigateToPanel("fc-export");
            else void handleRunPreflight();
          }
          break;
        case "open_file":
          setPickerState({ open: true, mode: "open_file", target: "open_media" });
          break;
        case "toggle_fullscreen":
          setIsFullscreen((f) => !f);
          break;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    aboutOpen,
    bindings,
    cancelMediaOperation,
    clipboardOpen,
    currentFrameNumber,
    handleJumpFirst,
    handleJumpLast,
    handleRunPreflight,
    handleStep,
    inspectedTaskId,
    jumpOpen,
    livePreflightBlocked,
    media,
    pickerState.open,
    plan,
    settingsOpen,
    transport.mode,
    showToast,
    stepGear,
    t.toasts,
  ]);

  const clipInFrame = useMemo(() => {
    const parsed = parseAddressToken(form.clipStart, form.addressKind);
    return parsed.address?.kind === "frame" ? parsed.address.number : null;
  }, [form.addressKind, form.clipStart]);

  const clipOutFrame = useMemo(() => {
    const parsed = parseAddressToken(form.clipEnd, form.addressKind);
    return parsed.address?.kind === "frame" ? parsed.address.number : null;
  }, [form.addressKind, form.clipEnd]);

  const taskList = useMemo(
    () =>
      Object.values(tasks).sort(
        (a, b) => b.createdAtIso.localeCompare(a.createdAtIso) || b.snapshot.task_id.localeCompare(a.snapshot.task_id),
      ),
    [tasks],
  );

  const latestActiveTask = useMemo(
    () => taskList.find((r) => !["succeeded", "failed", "cancelled", "interrupted"].includes(r.snapshot.phase)) ?? null,
    [taskList],
  );

  const inspectedTask = inspectedTaskId ? (tasks[inspectedTaskId] ?? null) : null;
  const isMock = transport.mode === "mock";
  const filename = media ? (media.identity.path.split(/[\\/]/).at(-1) ?? media.identity.path) : null;
  const streamDetails = media?.streams.find((stream) => stream.index === activeStreamIndex)?.details;
  const tags = streamDetails?.tags as Record<string, unknown> | undefined;
  const taggedEnd = typeof tags?.DURATION === "string" ? parseTimeToNanoseconds(tags.DURATION) : null;
  const taggedDuration = taggedEnd === null ? NaN : Number(taggedEnd) / 1e9 - Number(streamDetails?.start_time ?? 0);
  const streamDuration = Number(streamDetails?.duration);
  const timelineDuration = streamDuration > 0 ? streamDuration
    : taggedDuration > 0 ? taggedDuration : Number(media?.format.duration ?? NaN);
  const timeBase = preview?.time_base ?? indexPage?.time_base;
  const originTick = preview?.origin_tick ?? indexPage?.origin_tick;
  const presentationTick = preview?.frame.presentation_tick;
  const timelinePosition = timeBase && originTick != null && presentationTick != null
    ? Number(BigInt(presentationTick) - BigInt(originTick)) * timeBase.numerator / timeBase.denominator
    : null;
  const visibleMediaProgress = mediaOperation ?? (seekProgress && filename ? { ...seekProgress, filename } : null)
    ?? (indexingInBackground && indexPage && filename ? {
    filename,
    phase: "indexing" as const,
    frames: indexPage.indexed_through,
    percent: indexPage.progress_percent ?? null,
  } : null);

  const stopVisibleProgress = () => {
    if (mediaOperation || seekProgress) cancelMediaOperation();
    else if (media && activeStreamIndex !== null) {
      void transport.cancelIndex?.({ source: media.source, stream_index: activeStreamIndex })
        .then(() => loadIndexPage(media, activeStreamIndex, 1))
        .catch((error) => setStatusWarning(formatErrorNotice(error)));
    }
  };

  const canBuildFullIndex = Boolean(transport.startFullIndex && media && activeStreamIndex !== null &&
    !mediaOperation && !startingFullIndex && !indexPage?.indexing && !indexPage?.limit_reached &&
    !hasCompleteIndex(indexPage));

  const buildFullIndex = async () => {
    if (!canBuildFullIndex || !media || activeStreamIndex === null || !transport.startFullIndex ||
        fullIndexStart.current !== null) return;
    const generation = mediaGeneration.current;
    fullIndexStart.current = generation;
    setStartingFullIndex(true);
    try {
      const page = await transport.startFullIndex({ source: media.source, stream_index: activeStreamIndex });
      if (mediaGeneration.current !== generation) return;
      if (!indexMatchesStream(page, media.source, activeStreamIndex)) return;
      setIndexPage(page);
      setSeekRetry(null);
      setStatusWarning(null);
      const code = preflightError && "notice" in preflightError ? preflightError.notice.code : null;
      if (page.indexing || hasCompleteIndex(page)) {
        if (code === "clip_full_index_required" || code === "still_frame_number_pending") {
          setPreflightError((current) => current === preflightError ? null : current);
        }
      }
    } catch (error) {
      if (mediaGeneration.current === generation) setStatusWarning(formatErrorNotice(error));
    } finally {
      if (fullIndexStart.current === generation) {
        fullIndexStart.current = null;
        setStartingFullIndex(false);
      }
    }
  };

  const changeExportForm = (patch: Partial<ExportFormState>) => {
    preflightOperation.current?.abort();
    setPreflightError(null);
    setExportError(null);
    setForm((prev) => ({ ...prev, ...patch }));
    if (plan) setPlanStale("changed");
  };
  const rawRecoveryPlanId = !isMock && planStale === "used" && plan?.request.kind === "still" &&
    plan.request.format === "png" && form.kind === "still" && form.stillFormat === "png" &&
    supportsNativeStillLayout(activeVideoStream) && media?.source.source_id === plan.request.source.source_id &&
    media.source.revision === plan.request.source.revision && activeStreamIndex === plan.request.stream_index
    ? plan.plan_id : undefined;

  const navigateToPanel = useCallback((id: string) => {
    setCompactPane(id === "fc-media-panel" ? "preview" : "export");
    revealPanel(id);
  }, []);

  // Only reveal a new result, never each progress tick or confirmation change.
  useEffect(() => {
    if (plan) navigateToPanel("fc-plan");
  }, [navigateToPanel, plan]);
  useEffect(() => {
    if (taskList.length) navigateToPanel("fc-queue");
  }, [navigateToPanel, taskList.length]);
  useEffect(() => {
    if (preflightError) navigateToPanel("fc-preflight-error");
    else if (exportError) navigateToPanel("fc-export-error");
  }, [exportError, navigateToPanel, preflightError]);

  const inspectorExportBadge: "error" | "plan" | "queue" | null =
    preflightError || exportError ? "error" : plan ? "plan" : taskList.length > 0 ? "queue" : null;

  return (
    <I18nContext.Provider value={{ locale: settings.locale, t }}>
      <div className="fc-shell" data-empty={!media} data-queue={taskList.length > 0}>
        <TopBar
          shortcut={formatShortcutLabel(bindings.open_file)}
          onNavigate={media && !isFullscreen ? navigateToPanel : undefined}
          activePane={compactPane}
          exportBadge={inspectorExportBadge}
          mode={transport.mode}
          filename={filename}
          devSimOpen={devSimOpen}
          onToggleDevSim={() => setDevSimOpen((v) => !v)}
          onOpenMedia={() => setPickerState({ open: true, mode: "open_file", target: "open_media" })}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenAbout={() => setAboutOpen(true)}
          onToggleLocale={(next: Locale) => void patchSettingsSafe({ locale: next })}
        />

        <main className="fc-workspace">
          <div
            id="fc-media-panel"
            tabIndex={-1}
            role="region"
            aria-label={t.panelPreviewTitle}
            className="fc-panel fc-panel--left"
            style={{ width: isFullscreen ? "100%" : `${Math.round(splitRatio * 100)}%` }}
          >
            <MediaSummaryBar
              media={media}
              activeVideoStreamIndex={activeStreamIndex}
              onSelectVideoStream={(idx) => void handleSelectVideoStream(idx)}
            />

            {visibleMediaProgress && (
              <section className="fc-media-progress" aria-label={t.mediaOpen[visibleMediaProgress.phase]}>
                <div className="fc-media-progress__details">
                  <div className="fc-media-progress__row">
                    <strong role="status">{t.mediaOpen[visibleMediaProgress.phase]}</strong>
                    <span aria-hidden="true" className="fc-mono fc-media-progress__metrics">
                      {visibleMediaProgress.frames > 0 && <span>{t.mediaOpen.indexed(visibleMediaProgress.frames)}</span>}
                      {visibleMediaProgress.percent !== null && <span>{t.mediaOpen.percent(visibleMediaProgress.percent)}</span>}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={t.mediaOpen[visibleMediaProgress.phase]}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={visibleMediaProgress.percent ?? undefined}
                    aria-valuetext={visibleMediaProgress.percent !== null ? t.mediaOpen.percent(visibleMediaProgress.percent)
                      : visibleMediaProgress.frames > 0 ? t.mediaOpen.indexed(visibleMediaProgress.frames) : undefined}
                    className={`fc-media-progress__track${visibleMediaProgress.percent === null ? " fc-media-progress__track--indeterminate" : ""}`}
                  >
                    <span style={visibleMediaProgress.percent === null ? undefined : { width: `${visibleMediaProgress.percent}%` }} />
                  </div>
                  <span className="fc-media-progress__filename" title={visibleMediaProgress.filename}>{visibleMediaProgress.filename}</span>
                </div>
                <button type="button" className="fc-btn fc-btn--sm fc-btn--secondary" onClick={stopVisibleProgress}>
                  {t.cancel}
                </button>
              </section>
            )}
            {indexPage?.limit_reached && (
              <p role="status" className="fc-index-limit">{t.mediaOpen.frameLimit(indexPage.indexed_through)}</p>
            )}
            {seekRetry && media && activeStreamIndex !== null && (
              <div className="fc-index-limit fc-index-actions">
                <span role="status">{t.indexOptions.seekFailed}</span>
                {!seekRetry.wider && <button type="button" className="fc-btn fc-btn--sm"
                  onClick={() => void requestFramePreview(media, activeStreamIndex, seekRetry.target, previewQuality, true)}>
                  {t.indexOptions.expand}
                </button>}
                <button type="button" className="fc-btn fc-btn--sm" disabled={!canBuildFullIndex} onClick={() => void buildFullIndex()}>
                  {t.indexOptions.buildFull}
                </button>
              </div>
            )}

            <PreviewViewport
              openShortcut={formatShortcutLabel(bindings.open_file)}
              media={media}
              preview={preview}
              previewImageUrl={resolvePreviewImageUrl(preview?.image ?? null, previewHandleResolver)}
              quality={previewQuality}
              onChangeQuality={(q) => {
                setPreviewQuality(q);
                if (media && activeStreamIndex !== null && preview && demandNavigation) {
                  void requestFramePreview(media, activeStreamIndex, { kind: "relative", request_id: preview.request_id, offset: 0 }, q);
                } else if (media && activeStreamIndex !== null && currentFrameNumber !== null) {
                  void requestFramePreview(media, activeStreamIndex, { kind: "frame", number: currentFrameNumber }, q);
                }
              }}
              previewAudioStream={previewAudioStream}
              onChangePreviewAudio={setPreviewAudioStream}
              previewSubtitles={previewSubtitles}
              showFixtureControls={isMock}
              onChangePreviewSubtitles={setPreviewSubtitles}
              isFullscreen={isFullscreen}
              onToggleFullscreen={() => setIsFullscreen((v) => !v)}
              onOpenMedia={() => setPickerState({ open: true, mode: "open_file", target: "open_media" })}
              onCopyFrame={() => setClipboardOpen(true)}
              onDropFilePath={(path) => {
                if (transport.mode === "mock" && path !== "C:\\FrameClipperFixtures\\Theater.mkv") {
                  setStatusWarning(t.dropNotFixture);
                } else {
                  void handleOpenMedia(path);
                }
              }}
              statusWarning={statusWarning}
            />

            <TransportDeck
              shortcuts={bindings}
              index={indexPage}
              currentFrame={preview?.frame ?? null}
              originTick={originTick ?? null}
              timeBase={timeBase ?? null}
              showExportMarkers
              stepGear={stepGear}
              onSelectGear={setStepGear}
              precision={settings.precision}
              onChangePrecision={(p) => void patchSettingsSafe({ precision: p })}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onStep={(d) => void handleStep(d)}
              onJumpFirst={() => void handleJumpFirst()}
              onJumpLast={() => void handleJumpLast()}
              onMarkIn={() => {
                if (currentFrameNumber === null) return;
                preflightOperation.current?.abort();
                setForm((prev) => ({
                  ...prev,
                  kind: "clip",
                  addressKind: "frame",
                  clipStart: String(currentFrameNumber),
                }));
                if (plan) setPlanStale("changed");
                showToast(t.toasts.markedIn(currentFrameNumber));
              }}
              onMarkOut={() => {
                if (currentFrameNumber === null) return;
                preflightOperation.current?.abort();
                setForm((prev) => ({
                  ...prev,
                  kind: "clip",
                  addressKind: "frame",
                  clipEnd: String(currentFrameNumber),
                }));
                if (plan) setPlanStale("changed");
                showToast(t.toasts.markedOut(currentFrameNumber));
              }}
              onOpenJumpDialog={() => setJumpOpen(true)}
              canGrabCurrentFrame={currentFrameNumber !== null || (!isMock && timelinePosition !== null)}
              onGrabCurrentFrame={() => {
                if (currentFrameNumber !== null) {
                  changeExportForm({
                    kind: "still",
                    targetMode: "single",
                    addressKind: "frame",
                    singleTarget: String(currentFrameNumber),
                  });
                  showToast(t.toasts.grabbedFrame(`#${currentFrameNumber}`));
                  navigateToPanel("fc-export");
                } else if (!isMock && timelinePosition !== null) {
                  const timeText = timelinePosition.toFixed(9);
                  changeExportForm({
                    kind: "still",
                    targetMode: "single",
                    addressKind: "time",
                    singleTarget: timeText,
                  });
                  showToast(t.toasts.grabbedFrame(timeText));
                  navigateToPanel("fc-export");
                }
              }}
            />

            {indexPage?.on_demand ? (
              <TimeTimeline duration={timelineDuration} position={timelinePosition} preview={preview}
                onSeek={seekByTime} onLast={() => void handleJumpLast()}
                onStep={(direction) => void handleStep(stepGear * direction)}
                onBuildFull={canBuildFullIndex ? () => void buildFullIndex() : undefined} />
            ) : <FrameTimeline
              media={media}
              index={indexPage}
              pageSize={indexPageSize}
              currentFrameNumber={currentFrameNumber}
              clipInFrame={form.kind === "clip" ? clipInFrame : null}
              clipOutFrame={form.kind === "clip" ? clipOutFrame : null}
              zoom={timelineZoom}
              onChangeZoom={setTimelineZoom}
              onSeekFrame={(frameNum) => {
                if (media && activeStreamIndex !== null) {
                  setIsPlaying(false);
                  void requestFramePreview(media, activeStreamIndex, { kind: "frame", number: frameNum }, previewQuality);
                }
              }}
              onNavigateIndexPage={(firstFrame) => {
                if (media && activeStreamIndex !== null) {
                  void loadIndexPage(media, activeStreamIndex, firstFrame);
                }
              }}
            />}
          </div>

          {!isFullscreen && (
            <>
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t.panelResize}
                aria-controls="fc-media-panel"
                aria-valuemin={38}
                aria-valuemax={75}
                aria-valuenow={Math.round(splitRatio * 100)}
                tabIndex={0}
                className="fc-splitter"
                onKeyDown={(e) => {
                  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                  e.preventDefault();
                  e.stopPropagation();
                  const next = Math.min(0.75, Math.max(0.38, splitRatio + (e.key === "ArrowLeft" ? -0.025 : 0.025)));
                  setSplitRatio(next);
                  saveSplitRatio(next);
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  const startX = e.clientX;
                  const startRatio = splitRatio;
                  let nextRatio = startRatio;
                  const onMove = (moveEvent: MouseEvent) => {
                    const delta = (moveEvent.clientX - startX) / Math.max(600, window.innerWidth);
                    nextRatio = Math.min(0.75, Math.max(0.38, startRatio + delta));
                    setSplitRatio(nextRatio);
                  };
                  const onUp = () => {
                    window.removeEventListener("mousemove", onMove);
                    window.removeEventListener("mouseup", onUp);
                    saveSplitRatio(nextRatio);
                  };
                  window.addEventListener("mousemove", onMove);
                  window.addEventListener("mouseup", onUp);
                }}
              />

              <div
                className="fc-panel fc-panel--right"
                style={{ width: `${Math.round((1 - splitRatio) * 100)}%` }}
              >
                {media && (plan || taskList.length > 0 || preflightError || exportError) && (
                  <nav className="fc-inspector-nav" aria-label={t.panelExportTitle}>
                    <FcButton size="sm" variant="ghost" onClick={() => navigateToPanel("fc-export")}>
                      {t.workspace.inspectorSettings}
                    </FcButton>
                    {(plan || preflightError || exportError) && (
                      <FcButton
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          navigateToPanel(
                            preflightError
                              ? "fc-preflight-error"
                              : exportError && !plan
                                ? "fc-export-error"
                                : "fc-plan",
                          )
                        }
                      >
                        <span>{t.workspace.inspectorPlan}</span>
                        {(preflightError || exportError || plan?.status === "blocked") ? (
                          <span className="fc-inspector-nav__dot fc-inspector-nav__dot--error" aria-hidden="true" />
                        ) : plan?.status === "needs_confirmation" ? (
                          <span className="fc-inspector-nav__dot fc-inspector-nav__dot--warn" aria-hidden="true" />
                        ) : plan?.status === "ready" ? (
                          <span className="fc-inspector-nav__dot fc-inspector-nav__dot--ready" aria-hidden="true" />
                        ) : null}
                      </FcButton>
                    )}
                    {taskList.length > 0 && (
                      <FcButton size="sm" variant="ghost" onClick={() => navigateToPanel("fc-queue")}>
                        <span>{t.workspace.inspectorTasks}</span>
                        <span className="fc-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                          ({taskList.length})
                        </span>
                      </FcButton>
                    )}
                  </nav>
                )}
                <ExportPanel
                  onShowTasks={taskList.length ? () => navigateToPanel("fc-queue") : undefined}
                  shortcut={formatShortcutLabel(bindings.preflight)}
                  live={!isMock}
                  hasCurrentPreview={!isMock && timelinePosition !== null}
                  checking={checkingExport}
                  onCancelPreflight={() => preflightOperation.current?.abort()}
                  media={media}
                  index={indexPage}
                  precision={settings.precision}
                  activeVideoStreamIndex={activeStreamIndex}
                  currentFrameNumber={currentFrameNumber}
                  defaultOutputDirectory={settings.output_directory}
                  form={form}
                  onChangeForm={changeExportForm}
                  onFillCurrentSingle={() => {
                    if (currentFrameNumber !== null) {
                      setForm((prev) => ({ ...prev, addressKind: "frame", singleTarget: String(currentFrameNumber) }));
                      if (plan) setPlanStale("changed");
                    } else if (timelinePosition !== null) {
                      setForm((prev) => ({ ...prev, addressKind: "time", singleTarget: timelinePosition.toFixed(9) }));
                      if (plan) setPlanStale("changed");
                    }
                  }}
                  onFillCurrentClipStart={() => {
                    if (currentFrameNumber !== null) {
                      setForm((prev) => ({ ...prev, addressKind: "frame", clipStart: String(currentFrameNumber) }));
                      if (plan) setPlanStale("changed");
                      showToast(t.toasts.markedIn(currentFrameNumber));
                    }
                  }}
                  onFillCurrentClipEnd={() => {
                    if (currentFrameNumber !== null) {
                      setForm((prev) => ({ ...prev, addressKind: "frame", clipEnd: String(currentFrameNumber) }));
                      if (plan) setPlanStale("changed");
                      showToast(t.toasts.markedOut(currentFrameNumber));
                    }
                  }}
                  onBrowseOutputDir={(asDefault) =>
                    setPickerState({
                      open: true,
                      mode: "select_directory",
                      target: asDefault ? "settings_default" : "export_override",
                    })
                  }
                  onBuildFullIndex={canBuildFullIndex ? () => void buildFullIndex() : undefined}
                  onRunPreflight={() => void handleRunPreflight()}
                  preflightError={preflightError}
                  planStale={planStale === "changed"}
                />

                <ExportPlanCard
                  onEdit={() => navigateToPanel("fc-export")}
                  plan={plan}
                  index={indexPage}
                  precision={settings.precision}
                  stale={planStale}
                  acceptedConfirmations={acceptedConfirmations}
                  onToggleConfirmation={(id, checked) => {
                    setExportError(null);
                    setAcceptedConfirmations((prev) => ({ ...prev, [id]: checked }));
                  }}
                  onStartExport={() => void handleStartExport()}
                  exportError={exportError}
                  preservesRpu={!isMock && Boolean(liveClipAvailability?.preservesRpu)}
                />

                <TaskQueuePanel
                  onEdit={media ? () => navigateToPanel("fc-export") : undefined}
                  tasks={taskList}
                  onCancelTask={(id) =>
                    void transport
                      .cancelTask(id)
                      .then((snapshot) => {
                        setTasks((previous) => mergeTaskSnapshot(previous, snapshot));
                        if (isMock) showToast(t.toasts.taskCancelled(id));
                      })
                      .catch((e) => setExportError(toUiError(e)))
                  }
                  onRetryTask={(id) => void handleRetryTask(id)}
                  onInspectTask={(task) => setInspectedTaskId(task.snapshot.task_id)}
                  rawRecoveryPlanId={rawRecoveryPlanId}
                  onSwitchFailedPngToRaw={() => {
                    changeExportForm({ stillMode: "native_pixels", stillFormat: "raw" });
                    navigateToPanel("fc-export");
                  }}
                />
              </div>
            </>
          )}
        </main>

        {mockControl && (
          <DevSimBar
            open={devSimOpen}
            partialIndex={partialIndexSim}
            onTogglePartialIndex={(next) => {
              releaseActiveLocalHandle();
              setPartialIndexSim(next);
              const fresh = createMockTransport({
                partialIndex: next,
                delayPreview: async () => {
                  if (latencyRef.current > 0) {
                    await new Promise((r) => setTimeout(r, latencyRef.current));
                  }
                },
              });
              setTransport(fresh);
              setMedia(null);
              setIndexPage(null);
              setPreview(null);
              setPlan(null);
              setTasks({});
            }}
            onFinishIndex={() => {
              mockControl.finishIndex();
              if (media && activeStreamIndex !== null) {
                const currentFirst = indexPage?.frames[0]?.number ?? 1;
                void loadIndexPage(media, activeStreamIndex, currentFirst).then(() => {
                  showToast(t.toasts.indexCompleted);
                });
              }
            }}
            previewLatencyMs={previewLatencyMs}
            onChangePreviewLatency={(ms) => {
              setPreviewLatencyMs(ms);
              latencyRef.current = ms;
            }}
            onReopenSource={() => {
              if (media) void handleOpenMedia(media.identity.path);
            }}
            latestActiveTask={latestActiveTask}
            onAdvanceTask={(taskId, outcome) => {
              mockControl.advanceTask(taskId, outcome);
            }}
          />
        )}

        {toastMessage && (
          <div className="fc-toast" role="status" aria-live="polite">
            {toastMessage}
          </div>
        )}

        <PathPickerDialog
          open={pickerState.open}
          mode={pickerState.mode}
          transport={transport}
          onClose={() => setPickerState((p) => ({ ...p, open: false }))}
          onSelect={(selectedPath) => {
            setPickerState((p) => ({ ...p, open: false }));
            if (pickerState.target === "open_media") {
              void handleOpenMedia(selectedPath);
            } else if (pickerState.target === "settings_default") {
              void patchSettingsSafe({ output_directory: selectedPath }).then(() => showToast(t.toasts.settingsSaved));
            } else {
              setForm((prev) => ({ ...prev, outputDirOverride: selectedPath }));
              if (plan) setPlanStale("changed");
            }
          }}
        />

        <JumpToDialog
          open={jumpOpen}
          onClose={() => {
            if (inFlightPreviewRef.current) cancelMediaOperation();
            setJumpOpen(false);
          }}
          onJump={async (target) => {
            if (!media || activeStreamIndex === null) return null;
            if (target.kind === "frame" && !indexPage?.on_demand) {
              await ensureFramePageLoaded(media, activeStreamIndex, target.number, indexPage);
            }
            return requestFramePreview(media, activeStreamIndex, target, previewQuality);
          }}
        />

        <ClipboardDialog open={clipboardOpen} preview={preview} onClose={() => setClipboardOpen(false)} />

        <SettingsDialog
          open={settingsOpen}
          settings={settings}
          showFixtureSettings={isMock}
          getIndexCache={transport.getIndexCache}
          clearIndexCache={transport.clearIndexCache}
          onClose={() => setSettingsOpen(false)}
          onSave={async (patch) => {
            const modeChanged = patch.index_mode !== undefined && patch.index_mode !== (settings.index_mode ?? "on_demand");
            if (modeChanged) {
              cancelMediaOperation();
              setIsPlaying(false);
              setSeekRetry(null);
            }
            const updated = await patchSettingsSafe(patch);
            if (!updated) throw new Error(t.indexOptions.settingsError);
            if (modeChanged && media && activeStreamIndex !== null) {
              const page = await loadIndexPage(media, activeStreamIndex, 1);
              if (page.on_demand) {
                setIndexPage({ ...page, origin_tick: originTick ?? page.origin_tick, time_base: timeBase ?? page.time_base });
                if (preview) {
                  const target: PreviewAddress = preview.frame.number === null
                    ? { kind: "relative", request_id: preview.request_id, offset: 0 }
                    : { kind: "frame", number: preview.frame.number };
                  void requestFramePreview(media, activeStreamIndex, target, previewQuality);
                }
              }
            }
            showToast(t.toasts.settingsSaved);
          }}
          onBrowseDefaultDir={() =>
            setPickerState({ open: true, mode: "select_directory", target: "settings_default" })
          }
        />

        <AboutDialog open={aboutOpen} transport={transport} onClose={() => setAboutOpen(false)} />

        <TaskLogDialog task={inspectedTask} onClose={() => setInspectedTaskId(null)} />
      </div>
    </I18nContext.Provider>
  );
}
