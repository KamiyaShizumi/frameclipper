// SPDX-License-Identifier: GPL-3.0-or-later

import { FolderOpen, PlayCircle } from "lucide-react";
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
import { formatRelativeTime, parseAddressToken, resolveTimeInIndex } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcCheckbox, FcSegmented, FcSelect } from "./ui/index.ts";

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
  onRunPreflight: () => void;
  preflightError: string | null;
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
  onRunPreflight,
  preflightError,
  planStale,
}: ExportPanelProps) {
  const { t } = useI18n();
  const effectiveOutputDir = form.outputDirOverride ?? defaultOutputDirectory;
  const video = media?.streams.find((stream) => stream.index === activeVideoStreamIndex);
  const sideData = video?.details.side_data_list;
  const dolby = video?.codec === "hevc" && Array.isArray(sideData)
    ? sideData.find((entry) => typeof entry?.dv_profile === "number")
    : undefined;
  const hdrPngHint = live && form.stillFormat === "png" && video?.details.color_transfer === "smpte2084";
  const rpuHint = live && dolby?.rpu_present_flag === 1;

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

  return (
    <section className="fc-card" aria-label={t.panelExportTitle}>
      <div className="fc-card__title">
        <span>{t.panelExportTitle}</span>
        <FcSegmented
          ariaLabel={t.panelExportTitle}
          value={form.kind}
          options={[
            { value: "still", label: t.exportPanel.modeStill },
            { value: "clip", label: t.exportPanel.modeClip },
          ]}
          onChange={(kind) => onChangeForm({ kind })}
        />
      </div>

      {form.kind === "still" ? (
        <>
          <div className="fc-grid-2">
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
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.addressKindLabel}</span>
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
          </div>

          {form.targetMode === "single" && (
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.targetInputLabel}</span>
              <div className="fc-input-group">
                <input
                  type="text"
                  data-fc-text-input="true"
                  className="fc-input fc-mono"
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
                  value={form.intervalStep}
                  onChange={(e) => onChangeForm({ intervalStep: e.target.value })}
                />
              </div>
            </div>
          )}

          <div className="fc-grid-2">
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
                options={(live ? (form.stillMode === "native_pixels" ? ["raw"] : ["png", "ppm", "pam"]) as readonly StillFormat[] : STILL_FORMATS).map((fmt) => ({
                  value: fmt,
                  label: t.stillFormats[fmt],
                }))}
                onChange={(stillFormat) => onChangeForm({ stillFormat })}
              />
            </div>
          </div>

          {(hdrPngHint || rpuHint) && (
            <div className="fc-field">
              {hdrPngHint && <span className="fc-live-hint">{t.exportPanel.hdrPngHint}</span>}
              {rpuHint && <span className="fc-live-hint">{t.exportPanel.rpuHint}</span>}
            </div>
          )}

          <FcCheckbox
            checked={form.allowDuplicates}
            onChange={(allowDuplicates) => onChangeForm({ allowDuplicates })}
            label={t.exportPanel.allowDuplicates}
            description={t.exportPanel.allowDuplicatesHint}
          />
        </>
      ) : (
        <>
          <div className="fc-grid-2">
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.clipMode}</span>
              {live ? <span>{t.exportPanel.streamCopyMode} / MP4</span> : (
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
            <div className="fc-field">
              <span className="fc-field__label">{t.exportPanel.addressKindLabel}</span>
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
            <div className="fc-live-hint fc-mono" style={{ marginTop: -4 }}>
              {clipInclusiveHint}
            </div>
          )}

          {live ? (
            <div className="fc-field">
              {dolby?.dv_profile === 7 ? (
                <span className="fc-live-hint">{t.exportPanel.clipProfile7Hint}</span>
              ) : (
                <>
                  <span className="fc-live-hint">{t.exportPanel.clipDolbyHint}</span>
                  <span className="fc-live-hint">{t.exportPanel.clipScope}</span>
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
                  const options: { value: StreamSelection["action"]; label: string }[] =
                    !live && stream.kind === "subtitle"
                      ? [
                          { value: "retain", label: t.exportPanel.streamRetain },
                          { value: "separate", label: t.exportPanel.streamSeparate },
                          { value: "exclude", label: t.exportPanel.streamExclude },
                        ]
                      : [
                          { value: "retain", label: t.exportPanel.streamRetain },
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
            </div>
          )}
        </>
      )}

      <div className="fc-field">
        <span className="fc-field__label">{t.exportPanel.outputDirectory}</span>
        <div className="fc-input-group">
          <input
            type="text"
            readOnly
            className="fc-input fc-mono"
            value={effectiveOutputDir ?? ""}
            placeholder={t.exportPanel.noDefaultOutputDir}
          />
          <FcButton size="sm" icon={<FolderOpen size={13} />} onClick={() => onBrowseOutputDir(false)}>
            {t.browse}
          </FcButton>
        </div>
        {!defaultOutputDirectory && (
          <div className="fc-alert fc-alert--amber" style={{ marginTop: 4 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span>{t.exportPanel.noDefaultOutputDir}</span>
              <FcButton size="sm" variant="amber" onClick={() => onBrowseOutputDir(true)}>
                {t.exportPanel.setDefaultDir}
              </FcButton>
            </div>
          </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        {live && form.kind === "clip" ? (
          <span className="fc-live-hint">{t.exportPanel.validationLevel} / {t.exportPanel.validationDeep}</span>
        ) : (
          <FcSegmented
            ariaLabel={t.exportPanel.validationLevel}
            value={form.validation}
            options={[
              { value: "default", label: t.exportPanel.validationDefault },
              { value: "deep", label: t.exportPanel.validationDeep },
            ]}
            onChange={(validation) => onChangeForm({ validation })}
          />
        )}

        <FcButton
          variant="aqua"
          size="md"
          icon={<PlayCircle size={15} />}
          disabled={!media || checking}
          onClick={onRunPreflight}
        >
          <span>{checking ? t.formatNotice({ code: "still_checking", details: {} }).title : t.exportPanel.runPreflight}</span>
          <kbd className="fc-kbd">Ctrl+E</kbd>
        </FcButton>
        {checking && <FcButton onClick={onCancelPreflight}>{t.cancel}</FcButton>}
      </div>

      {planStale && (
        <div role="status" className="fc-alert fc-alert--amber">
          {t.exportPanel.preflightStale}
        </div>
      )}

      {preflightError && (
        <div role="alert" className="fc-alert fc-alert--crimson">
          {preflightError}
        </div>
      )}
    </section>
  );
}
