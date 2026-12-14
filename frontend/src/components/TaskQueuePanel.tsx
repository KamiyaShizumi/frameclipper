// SPDX-License-Identifier: GPL-3.0-or-later

import { FileText, RotateCw, XCircle } from "lucide-react";
import type { TaskRecord } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, type FcBadgeTone } from "./ui/index.ts";

export interface TaskQueuePanelProps {
  onEdit?: () => void;
  tasks: TaskRecord[];
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
  onInspectTask: (task: TaskRecord) => void;
  rawRecoveryPlanId?: string;
  onSwitchFailedPngToRaw?: () => void;
}

function phaseTone(phase: TaskRecord["snapshot"]["phase"]): FcBadgeTone {
  switch (phase) {
    case "succeeded":
      return "jade";
    case "failed":
    case "cancelled":
      return "crimson";
    case "interrupted":
    case "awaiting_confirmation":
      return "amber";
    case "running":
    case "verifying":
    case "committing":
      return "aqua";
    default:
      return "slate";
  }
}

export function TaskQueuePanel({
  tasks,
  onEdit,
  onCancelTask,
  onRetryTask,
  onInspectTask,
  rawRecoveryPlanId,
  onSwitchFailedPngToRaw,
}: TaskQueuePanelProps) {
  const { t } = useI18n();
  if (tasks.length === 0) return null;

  return (
    <section id="fc-queue" tabIndex={-1} className="fc-card fc-queue" aria-label={t.tasks.title}>
      {onEdit && <FcButton className="fc-edit" variant="ghost" onClick={onEdit}>
        <span aria-hidden="true">↑</span> {t.workspace.editExport}
      </FcButton>}
      <div className="fc-card__title">
        <span>{t.tasks.title}</span>
        <FcBadge tone="slate" className="fc-mono">
          {tasks.length}
        </FcBadge>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {tasks.map((record) => {
          const snap = record.snapshot;
          const isTerminal = ["succeeded", "failed", "cancelled", "interrupted"].includes(snap.phase);
          const canRetry = snap.retryable !== false && ["failed", "cancelled", "interrupted"].includes(snap.phase);
          const canSwitchToRaw = snap.phase === "failed" && snap.plan_id === rawRecoveryPlanId &&
            (snap.failure?.code === "hdr_png_metadata_unconfirmed" || snap.failure?.code === "hdr_png_unavailable");
          const step = snap.phase === "verifying" ? snap.verification_step : null;
          const label = step ? t.tasks.clipVerification[step] : t.taskPhases[snap.phase];
          const prog = snap.progress;
          const total = prog?.total && prog.total > 0 ? prog.total : null;
          const meter = total !== null && prog && step !== "audio" &&
            !(snap.phase === "committing" && prog.unit === "frames") ? { completed: prog.completed, total } : null;
          const frameCount = prog?.unit === "frames" && total !== null && (step === "video_frames" || step === "audio")
            ? t.tasks.verifiedFrames(prog.completed, total) : null;
          const pct = meter === null ? null : Math.min(100, (meter.completed / meter.total) * 100);

          return (
            <div
              key={snap.task_id}
              style={{
                padding: 9,
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--border-subtle)",
                background: "var(--bg-app)",
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <span className="fc-mono" style={{ fontSize: 12, fontWeight: 700 }}>
                  {snap.task_id} (seq #{snap.sequence})
                </span>
                <FcBadge tone={phaseTone(snap.phase)}>{label}</FcBadge>
              </div>

              {!isTerminal && (
                <div>
                  <div
                    className="fc-progress"
                    role="progressbar"
                    aria-valuemin={meter ? 0 : undefined}
                    aria-valuemax={meter?.total}
                    aria-valuenow={meter?.completed}
                    aria-valuetext={step === "video_frames" ? frameCount ?? undefined : undefined}
                    aria-label={label}
                  >
                    <div
                      className={`fc-progress__fill ${pct === null ? "fc-progress__fill--indeterminate" : ""}`.trim()}
                      style={pct !== null ? { width: `${pct}%` } : undefined}
                    />
                  </div>
                  {(meter || frameCount || snap.speed !== null || snap.eta_seconds !== null) && <div
                    className="fc-mono"
                    style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 3, display: "flex", gap: 10 }}
                  >
                    {frameCount ? <span>{frameCount}</span>
                      : meter && <span>{meter.completed} / {meter.total} ({Math.floor(pct ?? 0)}%)</span>}
                    {snap.speed !== null && <span>{t.tasks.speed}: {snap.speed}</span>}
                    {snap.eta_seconds !== null && <span>{t.tasks.eta}: {snap.eta_seconds}</span>}
                  </div>}
                </div>
              )}

              {snap.result && (
                <div className="fc-alert fc-alert--jade" style={{ fontSize: 11 }}>
                  <strong>{snap.result.validation === "simulated" ? t.tasks.simulatedNotice : t.tasks.writtenFiles}</strong>
                  {snap.result.actual_range && snap.result.validation !== "simulated" && (
                    <span className="fc-mono">
                      {t.tasks.clipResult(snap.result.actual_range.first, snap.result.actual_range.last,
                        snap.result.actual_range.count)}
                    </span>
                  )}
                  {snap.result.audio_copy && <span>{t.tasks.aacVerified(snap.result.audio_copy.packet_count)}</span>}
                  <span className="fc-mono">
                    {t.tasks.globalNumbers}: {snap.result.global_numbers.join(", ")}
                  </span>
                  <span className="fc-mono" style={{ overflowWrap: "anywhere" }}>
                    {snap.result.output_paths.join(" | ")}
                  </span>
                </div>
              )}

              {snap.failure && (
                <div role="alert" className="fc-alert fc-alert--crimson" style={{ fontSize: 11 }}>
                  <strong>{t.formatNotice(snap.failure).title}</strong>
                  <span>{t.formatNotice(snap.failure).description}</span>
                  {canSwitchToRaw && onSwitchFailedPngToRaw && (
                    <div><FcButton size="sm" onClick={onSwitchFailedPngToRaw}>{t.exportPanel.switchToRaw}</FcButton></div>
                  )}
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, flexWrap: "wrap" }}>
                {!isTerminal && (
                  <FcButton
                    size="sm"
                    variant="danger"
                    icon={<XCircle size={13} />}
                    disabled={!snap.cancellable}
                    onClick={() => onCancelTask(snap.task_id)}
                  >
                    {snap.cancellable ? t.tasks.cancelTask : t.tasks.commitLocked}
                  </FcButton>
                )}
                {canRetry && (
                  <FcButton
                    size="sm"
                    variant="amber"
                    icon={<RotateCw size={13} />}
                    onClick={() => onRetryTask(snap.task_id)}
                  >
                    {t.tasks.retryTask}
                  </FcButton>
                )}
                <FcButton size="sm" icon={<FileText size={13} />} onClick={() => onInspectTask(record)}>
                  {t.tasks.viewLog}
                </FcButton>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
