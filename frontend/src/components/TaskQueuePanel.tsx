// SPDX-License-Identifier: GPL-3.0-or-later

import { FileText, RotateCw, XCircle } from "lucide-react";
import type { TaskRecord } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcBadge, FcButton, type FcBadgeTone } from "./ui/index.ts";

export interface TaskQueuePanelProps {
  tasks: TaskRecord[];
  onCancelTask: (taskId: string) => void;
  onRetryTask: (taskId: string) => void;
  onInspectTask: (task: TaskRecord) => void;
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
  onCancelTask,
  onRetryTask,
  onInspectTask,
}: TaskQueuePanelProps) {
  const { t } = useI18n();

  return (
    <section className="fc-card" aria-label={t.tasks.title}>
      <div className="fc-card__title">
        <span>{t.tasks.title}</span>
        <FcBadge tone="slate" className="fc-mono">
          {tasks.length}
        </FcBadge>
      </div>

      {tasks.length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>{t.tasks.empty}</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {tasks.map((record) => {
            const snap = record.snapshot;
            const isTerminal = ["succeeded", "failed", "cancelled", "interrupted"].includes(snap.phase);
            const canRetry = snap.retryable !== false && ["failed", "cancelled", "interrupted"].includes(snap.phase);
            const prog = snap.progress;
            const pct =
              prog && prog.total !== null && prog.total > 0
                ? Math.min(100, Math.round((prog.completed / prog.total) * 100))
                : null;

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
                  <FcBadge tone={phaseTone(snap.phase)}>{t.taskPhases[snap.phase]}</FcBadge>
                </div>

                {!isTerminal && (
                  <div>
                    <div
                      className="fc-progress"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={pct === null ? undefined : 100}
                      aria-valuenow={pct ?? undefined}
                      aria-label={t.taskPhases[snap.phase]}
                    >
                      <div
                        className={`fc-progress__fill ${pct === null ? "fc-progress__fill--indeterminate" : ""}`.trim()}
                        style={pct !== null ? { width: `${pct}%` } : undefined}
                      />
                    </div>
                    <div
                      className="fc-mono"
                      style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 3, display: "flex", gap: 10 }}
                    >
                      <span>
                        {prog
                          ? prog.total === null
                            ? `${t.tasks.progressUnknown} (${prog.completed} ${prog.unit})`
                            : `${prog.completed} / ${prog.total} ${prog.unit} (${pct}%)`
                          : t.tasks.progressUnknown}
                      </span>
                      <span>
                        {t.tasks.speed}: {snap.speed ?? "--"}
                      </span>
                      <span>
                        {t.tasks.eta}: {snap.eta_seconds ?? "--"}
                      </span>
                    </div>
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
                  <div className="fc-alert fc-alert--crimson" style={{ fontSize: 11 }}>
                    <strong>{t.formatNotice(snap.failure).title}</strong>
                    <span>{t.formatNotice(snap.failure).description}</span>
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
      )}
    </section>
  );
}
