// SPDX-License-Identifier: GPL-3.0-or-later

import { AlertTriangle, CheckCircle2, Play, ShieldAlert } from "lucide-react";
import type { ExportPlan, IndexPage } from "../core/contract.ts";
import type { UiError } from "../core/exportCapabilities.ts";
import { formatTickRange } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, FcCheckbox } from "./ui/index.ts";

export interface ExportPlanCardProps {
  plan: ExportPlan | null;
  index: IndexPage | null;
  precision: "ms" | "us";
  stale: "changed" | "used" | null;
  acceptedConfirmations: Record<string, boolean>;
  onToggleConfirmation: (confirmationId: string, checked: boolean) => void;
  onStartExport: () => void;
  exportError: UiError | null;
  onEdit?: () => void;
  preservesRpu?: boolean;
}

export function ExportPlanCard({
  plan,
  index,
  precision,
  stale,
  acceptedConfirmations,
  onToggleConfirmation,
  onStartExport,
  exportError,
  onEdit,
  preservesRpu = false,
}: ExportPlanCardProps) {
  const { t } = useI18n();
  const exportErrorLocalized =
    exportError && "notice" in exportError
      ? t.formatNotice(exportError.notice)
      : exportError && "message" in exportError
        ? { title: exportError.message, description: "" }
        : null;

  if (!plan) {
    return exportErrorLocalized ? (
      <div tabIndex={-1} id="fc-export-error" role="alert" className="fc-alert fc-alert--crimson">
        <strong>{exportErrorLocalized.title}</strong>
        {exportErrorLocalized.description && <span>{exportErrorLocalized.description}</span>}
      </div>
    ) : null;
  }

  const statusBadge =
    stale === "used" ? (
      <FcBadge tone="slate">{t.planCard.statusUsed}</FcBadge>
    ) : plan.status === "ready" ? (
      <FcBadge tone="jade">{t.planCard.statusReady}</FcBadge>
    ) : plan.status === "needs_confirmation" ? (
      <FcBadge tone="amber">{t.planCard.statusNeedsConfirmation}</FcBadge>
    ) : (
      <FcBadge tone="crimson">{t.planCard.statusBlocked}</FcBadge>
    );

  const hasReencode =
    plan.streams.some((s) => s.action === "lossless_encode" || s.action === "lossy_encode") ||
    plan.confirmations.some((c) => c.code === "will_reencode");

  const isClip = plan.request.kind === "clip";
  const remainingConfirmations = plan.confirmations.filter((c) => !acceptedConfirmations[c.confirmation_id]).length;
  const canStart = !stale && plan.status !== "blocked" && remainingConfirmations === 0;

  let disabledReason: string | null = null;
  if (stale === "used") disabledReason = t.planCard.usedReason;
  else if (stale === "changed") disabledReason = t.planCard.staleReason;
  else if (plan.status === "blocked") disabledReason = t.planCard.blockedReason;
  else if (remainingConfirmations > 0) disabledReason = t.planCard.confirmRemaining(remainingConfirmations);

  const reqTimes = plan.requested_range
    ? formatTickRange(plan.requested_range, index?.origin_tick ?? null, index?.time_base ?? null, precision)
    : null;
  const actTimes = plan.actual_range
    ? formatTickRange(plan.actual_range, index?.origin_tick ?? null, index?.time_base ?? null, precision)
    : null;

  return (
    <section id="fc-plan" tabIndex={-1} className={`fc-card fc-card--plan-${plan.status}`} aria-label={t.planCard.title}>
      {onEdit && <FcButton className="fc-edit" variant="ghost" onClick={onEdit}>
        <span aria-hidden="true">↑</span> {t.workspace.editExport}
      </FcButton>}
      <div className="fc-card__title">
        <span>{t.planCard.title}</span>
        {statusBadge}
      </div>

      {isClip && plan.status !== "blocked" && (
        hasReencode ? (
          <div className="fc-alert fc-alert--amber" role="status">
            <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={14} /> {t.planCard.willReencodeBanner}
            </strong>
          </div>
        ) : (
          <div className="fc-alert fc-alert--aqua" role="status">
            <strong style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <CheckCircle2 size={14} /> {preservesRpu ? t.planCard.remuxPreservesRpu : t.planCard.remuxNoReencode}
            </strong>
          </div>
        )
      )}

      {isClip && (plan.requested_range || plan.actual_range) && (
        <div className="fc-grid-2" style={{ fontSize: 12 }}>
          {plan.requested_range && (
            <div style={{ padding: 8, borderRadius: 6, background: "var(--bg-app)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ fontWeight: 600, color: "var(--ink-secondary)" }}>{t.planCard.requestedRange}</div>
              <div className="fc-mono">
                #{plan.requested_range.first} → #{plan.requested_range.last} ({plan.requested_range.count}{" "}
                {t.planCard.framesCount})
              </div>
              {reqTimes?.start && reqTimes?.end && (
                <div className="fc-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {reqTimes.start} → {reqTimes.end} {t.planCard.exclusiveEnd}
                </div>
              )}
            </div>
          )}
          {plan.actual_range && (
            <div style={{ padding: 8, borderRadius: 6, background: "var(--bg-app)", border: "1px solid var(--border-subtle)" }}>
              <div style={{ fontWeight: 600, color: "var(--ink-secondary)" }}>{t.planCard.actualRange}</div>
              <div className="fc-mono">
                #{plan.actual_range.first} → #{plan.actual_range.last} ({plan.actual_range.count}{" "}
                {t.planCard.framesCount})
              </div>
              {actTimes?.start && actTimes?.end && (
                <div className="fc-mono" style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {actTimes.start} → {actTimes.end} {t.planCard.exclusiveEnd}
                </div>
              )}
              {plan.range_evidence && (
                <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                  {plan.range_evidence === "verified"
                    ? t.planCard.rangeEvidenceVerified
                    : t.planCard.rangeEvidenceEstimated}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {plan.request.kind === "still" && plan.frames.length > 0 && (
        <div>
          <div className="fc-field__label">{t.planCard.framesCount}</div>
          <div className="fc-mono" style={{ maxHeight: 72, overflowY: "auto", overflowWrap: "anywhere" }}>
            {plan.frames.map((frame) => `#${frame}`).join(", ")}
          </div>
        </div>
      )}

      {plan.streams.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t.planCard.streamPlan}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {plan.streams.map((s) => (
              <FcBadge
                key={s.stream_index}
                tone={
                  s.action === "unsupported"
                    ? "crimson"
                    : s.action === "lossless_encode" || s.action === "lossy_encode"
                      ? "amber"
                      : "slate"
                }
                className="fc-mono"
              >
                #{s.stream_index}: {t.streamActions[s.action]}
              </FcBadge>
            ))}
          </div>
          {plan.audio_copy && (
            <p className="fc-live-hint">
              {t.planCard.aacCopy(plan.audio_copy.stream_index, plan.audio_copy.packet_count,
                plan.audio_copy.sample_rate, plan.audio_copy.channels)}
            </p>
          )}
        </div>
      )}

      {plan.filename_templates.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
            {t.planCard.filenamePreview} ({t.planCard.expectedOutputs}: {plan.expected_outputs})
          </div>
          <div
            className="fc-mono"
            style={{
              fontSize: 11,
              padding: 7,
              borderRadius: 6,
              background: "var(--bg-app)",
              border: "1px solid var(--border-subtle)",
              maxHeight: 90,
              overflowY: "auto",
            }}
          >
            {plan.filename_templates.map((tpl, idx) => (
              <div key={idx}>{tpl}</div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 3 }}>{t.planCard.sequenceNote}</div>
        </div>
      )}

      {plan.warnings.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{t.planCard.warnings}</div>
          {plan.warnings.map((w, i) => {
            const loc = t.formatNotice(w);
            return (
              <div
                key={`${w.code}-${i}`}
                className={`fc-alert ${plan.status === "blocked" ? "fc-alert--crimson" : "fc-alert--amber"}`}
              >
                <strong>{loc.title}</strong>
                <span>{loc.description}</span>
              </div>
            );
          })}
        </div>
      )}

      {plan.confirmations.length > 0 && (
        <div
          style={{
            padding: 9,
            borderRadius: 6,
            border: "1px solid var(--amber-300)",
            background: "var(--amber-50)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: "var(--amber-800)", display: "flex", alignItems: "center", gap: 6 }}>
            <ShieldAlert size={14} /> {t.planCard.confirmationsTitle}
          </div>
          <div style={{ fontSize: 11, color: "var(--amber-800)" }}>{t.planCard.confirmationsHint}</div>
          {plan.confirmations.map((c) => {
            const loc = t.formatNotice(c);
            return (
              <FcCheckbox
                key={c.confirmation_id}
                checked={Boolean(acceptedConfirmations[c.confirmation_id])}
                onChange={(checked) => onToggleConfirmation(c.confirmation_id, checked)}
                label={<strong>{loc.title}</strong>}
                description={loc.description}
              />
            );
          })}
        </div>
      )}

      {exportErrorLocalized && (
        <div tabIndex={-1} id="fc-export-error" role="alert" className="fc-alert fc-alert--crimson">
          <strong>{exportErrorLocalized.title}</strong>
          {exportErrorLocalized.description && <span>{exportErrorLocalized.description}</span>}
        </div>
      )}

      <div className="fc-plan__commit">
        <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>{disabledReason ?? ""}</span>
        <FcButton variant="jade" size="md" icon={<Play size={14} />} disabled={!canStart} onClick={onStartExport}>
          {t.planCard.startExport}
        </FcButton>
      </div>
    </section>
  );
}
