// SPDX-License-Identifier: GPL-3.0-or-later

import { Disclosure } from "./ui/Disclosure.tsx";
import { FolderOpen, Image as ImageIcon, PlayCircle, Scissors } from "lucide-react";
import {
  CLIP_CONTAINERS,
  CLIP_ENCODERS,
  STILL_FORMATS,
  type FrameEntry,
  type IndexPage,
  type MediaSource,
  type StillFormat,
  type StreamSelection,
} from "../core/contract.ts";
import {
  evaluateClipAudioTrack,
  evaluateClipAvailability,
  evaluateLiveClipAudioIssues,
  evaluateStillAvailability,
  supportsNativeStillLayout,
  type LiveStillFormat,
  type UiError,
} from "../core/exportCapabilities.ts";
import { formatRelativeTime, parseAddressToken, resolveTimeInIndex } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcCheckbox, FcSegmented, FcSelect } from "./ui/index.ts";

export interface ExportFormState {
  kind: "still" | "clip";
  targetMode: "single" | "batch" | "interval";
  addressKind: "frame" | "time";
  singleTarget: string;
  batchTargets: string;
  intervalStart: string;
  intervalEnd: string;
  intervalStep: string;
  stillMode: "lossless_image" | "native_pixels";
  stillFormat: StillFormat;
  allowDuplicates: boolean;
  clipMode: "stream_copy" | "frame_accurate";
  clipStart: string;
  clipEnd: string;
  container: string;
  encoder: string | null;
  streamSelections: Record<number, StreamSelection["action"]>;
  outputDirOverride: string | null;
  validation: "default" | "deep";
}

export interface ExportPanelProps {
  onShowTasks?: () => void;
  shortcut: string;
  live?: boolean;
  hasCurrentPreview?: boolean;
  checking?: boolean;
  onCancelPreflight?: () => void;
  media: MediaSource | null;
  index: IndexPage | null;
  precision: "ms" | "us";
  activeVideoStreamIndex: number | null;
  currentFrameNumber: number | null;
  defaultOutputDirectory: string | null;
  form: ExportFormState;
  onChangeForm: (patch: Partial<ExportFormState>) => void;
  onFillCurrentSingle: () => void;
  onFillCurrentClipStart: () => void;
  onFillCurrentClipEnd: () => void;
  onBrowseOutputDir: (asDefault: boolean) => void;
  onBuildFullIndex?: () => void;
  onRunPreflight: () => void;
  preflightError: UiError | null;
  planStale: boolean;
}

function resolveLiveFrame(
  raw: string,
  addressKind: "frame" | "time",
  index: IndexPage | null,
  allowTail: boolean,
): { frame: FrameEntry | null; errorCode?: string } {
  if (!index || !raw.trim()) return { frame: null };
  const parsed = parseAddressToken(raw, addressKind);
  if (!parsed.address) return { frame: null, errorCode: parsed.errorCode };
  if (parsed.address.kind === "frame") {
    const num = parsed.address.number;
    const found = index.frames.find((f) => f.number === num) ?? null;
    if (!found) {
      return { frame: null, errorCode: index.status === "partial" ? "index_incomplete" : "frame_out_of_range" };
    }
    return { frame: found };
  }
  return resolveTimeInIndex(parsed.address.text, index, allowTail);
}

export function ExportPanel({
  onShowTasks,
  shortcut,
  live = false,
  hasCurrentPreview = false,
  checking = false,
  onCancelPreflight,
  media,
  index,
  precision,
  activeVideoStreamIndex,
  currentFrameNumber,
  defaultOutputDirectory,
  form,
  onChangeForm,
  onFillCurrentSingle,
  onFillCurrentClipStart,
  onFillCurrentClipEnd,
  onBrowseOutputDir,
  onBuildFullIndex,
  onRunPreflight,
  preflightError,
  planStale,
}: ExportPanelProps) {
  const { t } = useI18n();
  const effectiveOutputDir = form.outputDirOverride ?? defaultOutputDirectory;
  const video = media?.streams.find((stream) => stream.index === activeVideoStreamIndex);
  const stillAvailability = evaluateStillAvailability(video, form.stillMode, form.stillFormat, live);
  const clipAvailability = evaluateClipAvailability(media, video, index, live);
  const clipAudioIssues = evaluateLiveClipAudioIssues(media, form.streamSelections, live);

  const hdrPngInfoVisible =
    live &&
    form.kind === "still" &&
    form.stillMode === "lossless_image" &&
    form.stillFormat === "png" &&
    stillAvailability.hdrPngState === "hdr_pq_supported";
  const rpuInfoVisible = live && form.kind === "still" && stillAvailability.rpuSidecar;

  const preflightBlocked =
    live &&
    (form.kind === "still"
      ? Boolean(stillAvailability.selectedFormatBlockedReason)
      : Boolean(clipAvailability?.blocksPreflight) ||
        clipAudioIssues.unsupportedRetained ||
        clipAudioIssues.multipleRetained);

  const preflightErrorNotice = preflightError && "notice" in preflightError ? preflightError.notice : null;
  const canRecoverToRaw = form.kind === "still" && form.stillFormat !== "raw" && supportsNativeStillLayout(video);
  const preflightErrorLocalized = preflightErrorNotice
    ? t.formatNotice(preflightErrorNotice)
    : preflightError && "message" in preflightError
      ? { title: preflightError.message, description: "" }
      : null;

  const stillFormatOptions = (
    live
      ? ((form.stillMode === "native_pixels" ? ["raw"] : ["png", "ppm", "pam"]) as readonly LiveStillFormat[])
      : STILL_FORMATS
  ).map((fmt) => {
    if (!live || !(fmt in stillAvailability.formatAvailability)) {
      return { value: fmt, label: t.stillFormats[fmt] };
    }
    const availability = stillAvailability.formatAvailability[fmt as LiveStillFormat];
    if (availability.reasonCode === "raw_layout_unsupported") {
      return { value: fmt, label: t.stillFormats[fmt], disabled: true,
        description: t.formatNotice({ code: availability.reasonCode, details: {} }).description };
    }
    if (fmt === "png") {
      const label =
        stillAvailability.hdrPngState === "hdr_pq_supported"
          ? t.exportPanel.stillFormatPngHdrLabel
          : t.stillFormats.png;
      const description =
        stillAvailability.hdrPngState === "hdr_pq_supported"
          ? t.exportPanel.stillFormatDescPngHdr
          : stillAvailability.hdrPngState === "hdr_unsupported"
            ? t.exportPanel.stillFormatDescPngHdrUnsupported
            : t.exportPanel.stillFormatDescPngSdr;
      return { value: fmt, label, description, disabled: !availability.available };
    }
    if (fmt === "ppm" || fmt === "pam") {
      return {
        value: fmt,
        label: t.stillFormats[fmt],
        description: availability.available ? undefined : t.exportPanel.stillFormatDescSdrOnly,
        disabled: !availability.available,
      };
    }
    return {
      value: fmt,
      label: t.stillFormats[fmt],
      description: stillAvailability.rpuSidecar
        ? t.exportPanel.stillFormatDescRawRpu
        : t.exportPanel.stillFormatDescRaw,
      disabled: !availability.available,
    };
  });

  const singleResolved =
    form.kind === "still" && form.targetMode === "single"
      ? resolveLiveFrame(form.singleTarget, form.addressKind, index, false)
      : { frame: null };

  const clipStartResolved =
    form.kind === "clip" ? resolveLiveFrame(form.clipStart, form.addressKind, index, true) : { frame: null };
  const clipEndResolved =
    form.kind === "clip" ? resolveLiveFrame(form.clipEnd, form.addressKind, index, true) : { frame: null };

  const formatFrameTime = (frame: FrameEntry): string =>
    formatRelativeTime(frame.presentation_tick, index?.origin_tick ?? null, index?.time_base ?? null, precision) ??
    t.unknown;

  const clipInclusiveHint =
    clipStartResolved.frame && clipEndResolved.frame
      ? clipEndResolved.frame.number >= clipStartResolved.frame.number
        ? t.exportPanel.inclusiveCountHint(
            clipStartResolved.frame.number,
            clipEndResolved.frame.number,
            clipEndResolved.frame.number - clipStartResolved.frame.number + 1,
          )
        : t.formatNotice({ code: "range_reversed", details: {} }).title
      : null;

  const formatSummary =
    form.kind === "still"
      ? form.stillMode === "native_pixels"
        ? t.stillFormats.raw
        : stillAvailability.hdrPngState === "hdr_pq_supported" && form.stillFormat === "png" && live
          ? t.exportPanel.stillFormatPngHdrLabel
          : t.stillFormats[form.stillFormat]
      : live
        ? `${t.exportPanel.streamCopyMode} / MP4`
        : `${form.clipMode === "stream_copy" ? t.exportPanel.streamCopyMode : t.exportPanel.frameAccurateMode} / ${form.container.toUpperCase()}`;

  return (
    <section className="fc-card fc-export" id="fc-export" tabIndex={-1} aria-label={t.panelExportTitle}>
      <div className="fc-export__kind">
        <FcSegmented
          ariaLabel={t.panelExportTitle}
          value={form.kind}
          options={[
            { value: "still", label: t.exportPanel.modeStill, icon: <ImageIcon size={14} /> },
            { value: "clip", label: t.exportPanel.modeClip, icon: <Scissors size={14} /> },
          ]}
          onChange={(kind) => onChangeForm({ kind })}
        />
      </div>

      {form.kind === "still" ? (
        <>
          <div className="fc-task-section">
            <div className="fc-task-section__head">
              <span className="fc-task-section__title">
                <span className="fc-task-section__num fc-mono">01</span>
                <span>{t.workspace.sectionTarget}</span>
              </span>
              <FcSegmented
                ariaLabel={t.exportPanel.addressKindLabel}
                value={form.addressKind}
                options={[
                  { value: "frame", label: t.exportPanel.addressKindFrame },
                  { value: "time", label: t.exportPanel.addressKindTime },
                ]}
                onChange={(addressKind) => onChangeForm({ addressKind })}
              />
            </div>

            <div className="fc-export__target">
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.targetMode}</span>
                <FcSegmented
                  ariaLabel={t.exportPanel.targetMode}
                  value={form.targetMode}
                  options={[
                    { value: "single", label: t.exportPanel.targetSingle },
                    { value: "batch", label: t.exportPanel.targetBatch },
                    { value: "interval", label: t.exportPanel.targetInterval },
                  ]}
                  onChange={(targetMode) => onChangeForm({ targetMode })}
                />
              </div>
            </div>

            {form.targetMode === "single" && (
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.targetInputLabel}</span>
                <div className="fc-input-group">
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    aria-label={t.exportPanel.targetInputLabel}
                    value={form.singleTarget}
                    onChange={(e) => onChangeForm({ singleTarget: e.target.value })}
                    placeholder={form.addressKind === "frame" ? "1" : "0.250"}
                  />
                  <FcButton size="sm" disabled={currentFrameNumber === null && !hasCurrentPreview} onClick={onFillCurrentSingle}>
                    {t.exportPanel.useCurrentFrame}
                  </FcButton>
                </div>
                {singleResolved.frame ? (
                  <div className="fc-live-hint fc-mono">
                    {t.exportPanel.mappedFrameHint(singleResolved.frame.number, formatFrameTime(singleResolved.frame))}
                  </div>
                ) : singleResolved.errorCode && !index?.on_demand ? (
                  <div className="fc-live-hint fc-live-hint--error">
                    {t.formatNotice({ code: singleResolved.errorCode, details: { indexed_through: index?.indexed_through } }).title}
                  </div>
                ) : null}
              </div>
            )}

            {form.targetMode === "batch" && (
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.targetBatch}</span>
                <textarea
                  data-fc-text-input="true"
                  className="fc-textarea fc-mono"
                  aria-label={t.exportPanel.targetBatch}
                  value={form.batchTargets}
                  onChange={(e) => onChangeForm({ batchTargets: e.target.value })}
                  placeholder="1, 0.250, f:3"
                />
                <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>{t.exportPanel.batchHint}</span>
              </div>
            )}

            {form.targetMode === "interval" && (
              <div className="fc-grid-2">
                <div className="fc-field">
                  <span className="fc-field__label">{t.exportPanel.intervalStart}</span>
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    aria-label={t.exportPanel.intervalStart}
                    value={form.intervalStart}
                    onChange={(e) => onChangeForm({ intervalStart: e.target.value })}
                  />
                </div>
                <div className="fc-field">
                  <span className="fc-field__label">{t.exportPanel.intervalEnd}</span>
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    aria-label={t.exportPanel.intervalEnd}
                    value={form.intervalEnd}
                    onChange={(e) => onChangeForm({ intervalEnd: e.target.value })}
                  />
                </div>
                <div className="fc-field">
                  <span className="fc-field__label">{t.exportPanel.intervalStep}</span>
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    aria-label={t.exportPanel.intervalStep}
                    value={form.intervalStep}
                    onChange={(e) => onChangeForm({ intervalStep: e.target.value })}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="fc-task-section">
            <div className="fc-task-section__head">
              <span className="fc-task-section__title">
                <span className="fc-task-section__num fc-mono">02</span>
                <span>{t.workspace.sectionFormat}</span>
              </span>
              <span className="fc-task-section__summary fc-mono">{formatSummary}</span>
            </div>

            <div className="fc-grid-2 fc-export__format">
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.stillMode}</span>
                <FcSelect
                  ariaLabel={t.exportPanel.stillMode}
                  value={form.stillMode}
                  options={[
                    { value: "lossless_image", label: t.exportPanel.losslessImageMode },
                    { value: "native_pixels", label: t.exportPanel.nativePixelsMode },
                  ]}
                  onChange={(stillMode) =>
                    onChangeForm({
                      stillMode,
                      stillFormat: stillMode === "native_pixels" ? "raw" : "png",
                    })
                  }
                />
              </div>

              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.stillFormat}</span>
                <FcSelect
                  ariaLabel={t.exportPanel.stillFormat}
                  value={form.stillFormat}
                  options={stillFormatOptions}
                  onChange={(stillFormat) => onChangeForm({ stillFormat })}
                />
              </div>
            </div>

            {stillAvailability.selectedFormatBlockedReason && (
              <div role="alert" className="fc-alert fc-alert--crimson">
                <strong>{t.exportPanel.stillFormatUnavailableTitle}</strong>
                <span>
                  {t.formatNotice({ code: stillAvailability.selectedFormatBlockedReason, details: {} }).description}
                </span>
                {stillAvailability.recommendedFallback && (
                  <div style={{ marginTop: 4 }}>
                    {stillAvailability.recommendedFallback === "png" ? (
                    <FcButton
                      size="sm"
                      onClick={() => onChangeForm({ stillMode: "lossless_image", stillFormat: "png" })}
                    >
                      {t.exportPanel.switchToHdrPng}
                    </FcButton>
                  ) : (
                  <FcButton
                    size="sm"
                    onClick={() => onChangeForm({ stillMode: "native_pixels", stillFormat: "raw" })}
                  >
                    {t.exportPanel.switchToRaw}
                  </FcButton>
                  )}
                  </div>
                )}
              </div>
            )}

            {!stillAvailability.selectedFormatBlockedReason && (hdrPngInfoVisible || rpuInfoVisible) && (
              <div className="fc-alert fc-alert--aqua" role="status">
                {hdrPngInfoVisible && <span>{t.exportPanel.hdrPngHint}</span>}
                {rpuInfoVisible && <span>{t.exportPanel.rpuHint}</span>}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="fc-task-section">
            <div className="fc-task-section__head">
              <span className="fc-task-section__title">
                <span className="fc-task-section__num fc-mono">01</span>
                <span>{t.workspace.sectionTarget}</span>
              </span>
              <FcSegmented
                ariaLabel={t.exportPanel.addressKindLabel}
                value={form.addressKind}
                options={[
                  { value: "frame", label: t.exportPanel.addressKindFrame },
                  { value: "time", label: t.exportPanel.addressKindTime },
                ]}
                onChange={(addressKind) => onChangeForm({ addressKind })}
              />
            </div>

            <div className="fc-grid-2">
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.clipStart}</span>
                <div className="fc-input-group">
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    value={form.clipStart}
                    aria-label={t.exportPanel.clipStart}
                    onChange={(e) => onChangeForm({ clipStart: e.target.value })}
                  />
                  <FcButton size="sm" disabled={currentFrameNumber === null} onClick={onFillCurrentClipStart}>
                    I
                  </FcButton>
                </div>
                {clipStartResolved.frame && (
                  <span className="fc-live-hint fc-mono">
                    #{clipStartResolved.frame.number} ({formatFrameTime(clipStartResolved.frame)})
                  </span>
                )}
              </div>
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.clipEnd}</span>
                <div className="fc-input-group">
                  <input
                    type="text"
                    data-fc-text-input="true"
                    className="fc-input fc-mono"
                    value={form.clipEnd}
                    aria-label={t.exportPanel.clipEnd}
                    onChange={(e) => onChangeForm({ clipEnd: e.target.value })}
                  />
                  <FcButton size="sm" disabled={currentFrameNumber === null} onClick={onFillCurrentClipEnd}>
                    O
                  </FcButton>
                </div>
                {clipEndResolved.frame && (
                  <span className="fc-live-hint fc-mono">
                    #{clipEndResolved.frame.number} ({formatFrameTime(clipEndResolved.frame)})
                  </span>
                )}
              </div>
            </div>

            {clipInclusiveHint && (
              <div className="fc-live-hint fc-mono">
                {clipInclusiveHint}
              </div>
            )}
          </div>

          <div className="fc-task-section">
            <div className="fc-task-section__head">
              <span className="fc-task-section__title">
                <span className="fc-task-section__num fc-mono">02</span>
                <span>{t.workspace.sectionFormat}</span>
              </span>
              <span className="fc-task-section__summary fc-mono">{formatSummary}</span>
            </div>

            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.clipMode}</span>
              {live ? <span className="fc-mono" style={{ fontSize: 12 }}>{t.exportPanel.streamCopyMode} / MP4</span> : (
                <FcSelect
                  ariaLabel={t.exportPanel.clipMode}
                  value={form.clipMode}
                  options={[
                    { value: "stream_copy", label: t.exportPanel.streamCopyMode },
                    { value: "frame_accurate", label: t.exportPanel.frameAccurateMode },
                  ]}
                  onChange={(clipMode) => onChangeForm({ clipMode })}
                />
              )}
            </div>

          {live ? (
            <div className="fc-field">
              {clipAvailability?.status === "unsupported_profile7" && (
                <div role="alert" className="fc-alert fc-alert--crimson">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong>{t.exportPanel.clipProfile7Title}</strong>
                    <FcBadge tone="crimson">{t.exportPanel.clipProfile7Badge}</FcBadge>
                  </div>
                  <span>{t.exportPanel.clipProfile7Hint}</span>
                  <div style={{ marginTop: 4 }}>
                    <FcButton size="sm" onClick={() => onChangeForm({ kind: "still" })}>
                      {t.exportPanel.switchToStill}
                    </FcButton>
                  </div>
                </div>
              )}

              {clipAvailability?.status === "unsupported_container" && (
                <div role="alert" className="fc-alert fc-alert--crimson">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong>{t.exportPanel.clipContainerUnsupportedTitle}</strong>
                    <FcBadge tone="crimson">{t.exportPanel.clipUnavailableBadge}</FcBadge>
                  </div>
                  <span>{t.exportPanel.clipContainerUnsupportedHint}</span>
                  <div style={{ marginTop: 4 }}>
                    <FcButton size="sm" onClick={() => onChangeForm({ kind: "still" })}>
                      {t.exportPanel.switchToStill}
                    </FcButton>
                  </div>
                </div>
              )}

              {clipAvailability?.status === "unsupported_source" && (
                <div role="alert" className="fc-alert fc-alert--crimson">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <strong>{t.exportPanel.clipSourceUnsupportedTitle}</strong>
                    <FcBadge tone="crimson">{t.exportPanel.clipUnavailableBadge}</FcBadge>
                  </div>
                  <span>{t.exportPanel.clipSourceUnsupportedHint}</span>
                  <div style={{ marginTop: 4 }}>
                    <FcButton size="sm" onClick={() => onChangeForm({ kind: "still" })}>
                      {t.exportPanel.switchToStill}
                    </FcButton>
                  </div>
                </div>
              )}

              {(clipAvailability?.status === "ready_profile81" ||
                clipAvailability?.status === "needs_full_index") && (
                <>
                  <div role="status" className="fc-alert fc-alert--aqua">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <strong>{t.exportPanel.clipProfile81ReadyTitle}</strong>
                      {clipAvailability?.status === "ready_profile81" && !preflightBlocked && (
                        <FcBadge tone="jade">{t.exportPanel.clipProfile81ReadyBadge}</FcBadge>
                      )}
                    </div>
                    <span>{t.exportPanel.clipDolbyHint}</span>
                    <span className="fc-live-hint">{t.exportPanel.clipScope}</span>
                  </div>
                  {clipAvailability?.status === "needs_full_index" && (
                    <div role="status" className="fc-alert fc-alert--amber">
                      <strong>{t.exportPanel.clipNeedsFullIndexTitle}</strong>
                      <span>
                        {clipAvailability.limitReached
                          ? t.exportPanel.clipIndexLimitHint
                          : t.exportPanel.clipNeedsFullIndexHint}
                      </span>
                      {clipAvailability.canOfferFullIndex && onBuildFullIndex && (
                        <div style={{ marginTop: 4 }}>
                          <FcButton size="sm" onClick={onBuildFullIndex}>
                            {t.indexOptions.buildFull}
                          </FcButton>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="fc-grid-2">
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.container}</span>
                <FcSelect
                  ariaLabel={t.exportPanel.container}
                  value={form.container}
                  options={CLIP_CONTAINERS.map((c) => ({ value: c, label: c.toUpperCase() }))}
                  onChange={(container) => onChangeForm({ container })}
                />
              </div>
              <div className="fc-field">
                <span className="fc-field__label">{t.exportPanel.videoEncoder}</span>
                <FcSelect
                  ariaLabel={t.exportPanel.videoEncoder}
                  value={form.encoder ?? "auto"}
                  options={CLIP_ENCODERS.map((enc) => ({
                    value: enc ?? "auto",
                    label: enc ?? t.exportPanel.encoderAuto,
                  }))}
                  onChange={(val) => onChangeForm({ encoder: val === "auto" ? null : val })}
                />
              </div>
            </div>
          )}

          {media && (
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.streamSelection}</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                {media.streams.map((stream) => {
                  const isRef = stream.index === activeVideoStreamIndex;
                  const currentAction = form.streamSelections[stream.index] ?? (live ? "exclude" : "retain");
                  const audioEligibility = evaluateClipAudioTrack(stream, live);
                  const options: {
                    value: StreamSelection["action"];
                    label: string;
                    description?: string;
                    disabled?: boolean;
                  }[] =
                    !live && stream.kind === "subtitle"
                      ? [
                          { value: "retain", label: t.exportPanel.streamRetain },
                          { value: "separate", label: t.exportPanel.streamSeparate },
                          { value: "exclude", label: t.exportPanel.streamExclude },
                        ]
                      : [
                          {
                            value: "retain",
                            label: t.exportPanel.streamRetain,
                            description: audioEligibility.supported ? undefined : t.exportPanel.clipAudioUnsupportedHint,
                            disabled: !audioEligibility.supported,
                          },
                          { value: "exclude", label: t.exportPanel.streamExclude },
                        ];

                  const tagClass =
                    stream.kind === "video" || stream.kind === "audio" || stream.kind === "subtitle"
                      ? `fc-stream-tag fc-stream-tag--${stream.kind}`
                      : "fc-stream-tag";

                  return (
                    <div
                      key={stream.index}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        flexWrap: "wrap",
                        padding: "4px 8px",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--bg-app)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <span style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span className={tagClass}>{t.streamKindShort[stream.kind]}</span>
                        <strong className="fc-mono">#{stream.index}</strong>
                        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {stream.title ?? t.streamKinds[stream.kind]}
                        </span>
                        <span className="fc-mono" style={{ color: "var(--ink-muted)", fontSize: 11 }}>
                          {stream.codec ?? t.unknown}
                          {stream.language ? ` (${stream.language})` : ""}
                        </span>
                      </span>
                      {isRef ? (
                        <span style={{ fontSize: 11, color: "var(--aqua-700)", fontWeight: 600, whiteSpace: "nowrap" }}>
                          {t.exportPanel.referenceStreamLocked}
                        </span>
                      ) : live && stream.kind !== "audio" ? (
                        <span className="fc-live-hint">{t.exportPanel.streamExclude}</span>
                      ) : live && stream.kind === "audio" && !audioEligibility.supported && currentAction !== "retain" ? (
                        <span className="fc-live-hint" title={t.exportPanel.clipAudioUnsupportedHint}>
                          {t.exportPanel.streamExclude} ({t.exportPanel.clipAudioUnsupportedHint})
                        </span>
                      ) : (
                        <div style={{ width: 132, flexShrink: 0 }}>
                          <FcSelect
                            ariaLabel={`Stream #${stream.index}`}
                            value={currentAction}
                            options={options}
                            onChange={(action) =>
                              onChangeForm({
                                streamSelections: { ...form.streamSelections, [stream.index]: action },
                              })
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {clipAudioIssues.multipleRetained && (
                <div role="alert" className="fc-alert fc-alert--amber">
                  {t.exportPanel.clipAudioMultipleHint}
                </div>
              )}
            </div>
          )}
          </div>
        </>
      )}

      <div className="fc-task-section fc-export__destination">
        <div className="fc-task-section__head">
          <span className="fc-task-section__title">
            <span className="fc-task-section__num fc-mono">03</span>
            <span>{t.workspace.sectionDestination}</span>
          </span>
          {!defaultOutputDirectory && (
            <FcButton variant="ghost" onClick={() => onBrowseOutputDir(true)}>
              {t.exportPanel.setDefaultDir}
            </FcButton>
          )}
        </div>
        <div className="fc-input-group">
          <input
            type="text"
            readOnly
            className="fc-input fc-mono"
            value={effectiveOutputDir ?? ""}
            aria-label={t.exportPanel.outputDirectory}
            placeholder={t.workspace.chooseFolder}
          />
          <FcButton size="sm" icon={<FolderOpen size={13} />} onClick={() => onBrowseOutputDir(false)}>
            {t.browse}
          </FcButton>
        </div>

      </div>

      {live && form.kind === "clip" ? (
        <span className="fc-live-hint">{t.exportPanel.validationLevel} / {t.exportPanel.validationDeep}</span>
      ) : (
        <Disclosure label={t.workspace.advanced} summary={<>
          <span>{t.workspace.advanced}</span>
          <span className="fc-disclosure__value">
            {form.validation === "deep" ? t.exportPanel.validationDeep : t.exportPanel.validationDefault}
          </span>
        </>}>
          <div className="fc-export__options">
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.validationLevel}</span>
              <FcSegmented
                ariaLabel={t.exportPanel.validationLevel}
                value={form.validation}
                options={[
                  { value: "default", label: t.exportPanel.validationDefault },
                  { value: "deep", label: t.exportPanel.validationDeep },
                ]}
                onChange={(validation) => onChangeForm({ validation })}
              />
            </div>
            {form.kind === "still" && form.targetMode !== "single" && (
              <FcCheckbox
                checked={form.allowDuplicates}
                onChange={(allowDuplicates) => onChangeForm({ allowDuplicates })}
                label={t.exportPanel.allowDuplicates}
                description={t.exportPanel.allowDuplicatesHint}
              />
            )}
          </div>
        </Disclosure>
      )}

      <div className="fc-export__commit" aria-busy={checking}>

        <FcButton
          variant="aqua"
          size="md"
          icon={<PlayCircle size={15} />}
          disabled={!media || checking || preflightBlocked}
          onClick={onRunPreflight}
        >
          <span>{checking ? t.formatNotice({ code: "still_checking", details: {} }).title : t.exportPanel.runPreflight}</span>
          <kbd className="fc-kbd">{shortcut}</kbd>
        </FcButton>
        {checking && <FcButton onClick={onCancelPreflight}>{t.cancel}</FcButton>}
        {!checking && onShowTasks && (
          <FcButton variant="ghost" aria-controls="fc-queue" onClick={onShowTasks}>
            {t.tasks.title}<span aria-hidden="true">↓</span>
          </FcButton>
        )}
      </div>

      {planStale && (
        <div role="status" className="fc-alert fc-alert--amber">
          {t.exportPanel.preflightStale}
        </div>
      )}

      {preflightErrorLocalized && (
        <div id="fc-preflight-error" tabIndex={-1} role="alert" className="fc-alert fc-alert--crimson">
          <strong>{preflightErrorLocalized.title}</strong>
          {preflightErrorLocalized.description && <span>{preflightErrorLocalized.description}</span>}
          {canRecoverToRaw && preflightErrorNotice &&
            (preflightErrorNotice.code === "hdr_png_unavailable" ||
              preflightErrorNotice.code === "still_sdr_only") && (
              <div style={{ marginTop: 4 }}>
                <FcButton
                  size="sm"
                  onClick={() => onChangeForm({ stillMode: "native_pixels", stillFormat: "raw" })}
                >
                  {t.exportPanel.switchToRaw}
                </FcButton>
              </div>
            )}
          {preflightErrorNotice?.code === "clip_profile_unsupported" && (
            <div style={{ marginTop: 4 }}>
              <FcButton size="sm" onClick={() => onChangeForm({ kind: "still" })}>
                {t.exportPanel.switchToStill}
              </FcButton>
            </div>
          )}
          {preflightErrorNotice?.code === "still_frame_number_pending" &&
            onBuildFullIndex &&
            !index?.limit_reached && (
              <div style={{ marginTop: 4 }}>
                <FcButton size="sm" onClick={onBuildFullIndex}>
                  {t.indexOptions.buildFull}
                </FcButton>
              </div>
            )}
        </div>
      )}
    </section>
  );
}
