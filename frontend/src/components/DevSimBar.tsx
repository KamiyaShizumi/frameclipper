// SPDX-License-Identifier: GPL-3.0-or-later

import { FastForward, RefreshCw, ShieldAlert, Skull } from "lucide-react";
import type { TaskRecord } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcSegmented, FcSwitch } from "./ui/index.ts";

export interface DevSimBarProps {
  open: boolean;
  partialIndex: boolean;
  onTogglePartialIndex: (next: boolean) => void;
  onFinishIndex: () => void;
  previewLatencyMs: number;
  onChangePreviewLatency: (ms: number) => void;
  onReopenSource: () => void;
  latestActiveTask: TaskRecord | null;
  onAdvanceTask: (taskId: string, outcome?: "failed" | "interrupted") => void;
}

export function DevSimBar({
  open,
  partialIndex,
  onTogglePartialIndex,
  onFinishIndex,
  previewLatencyMs,
  onChangePreviewLatency,
  onReopenSource,
  latestActiveTask,
  onAdvanceTask,
}: DevSimBarProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <aside className="fc-devsim" aria-label={t.devSim.title}>
      <strong>{t.devSim.title}</strong>
      <FcSwitch checked={partialIndex} onChange={onTogglePartialIndex} label={t.devSim.partialIndex} />
      <FcButton size="sm" onClick={onFinishIndex}>
        {t.devSim.finishIndex}
      </FcButton>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span>{t.devSim.previewLatency}:</span>
        <FcSegmented
          value={String(previewLatencyMs)}
          options={[
            { value: "0", label: "0 ms" },
            { value: "350", label: "350 ms" },
            { value: "900", label: "900 ms" },
          ]}
          onChange={(v) => onChangePreviewLatency(Number(v))}
        />
      </div>
      <FcButton size="sm" icon={<RefreshCw size={13} />} onClick={onReopenSource}>
        {t.devSim.reopenSource}
      </FcButton>
      {latestActiveTask ? (
        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <span className="fc-mono">{latestActiveTask.snapshot.task_id}:</span>
          <FcButton
            size="sm"
            variant="aqua"
            icon={<FastForward size={13} />}
            onClick={() => onAdvanceTask(latestActiveTask.snapshot.task_id)}
          >
            {t.devSim.advanceTask}
          </FcButton>
          <FcButton
            size="sm"
            variant="danger"
            icon={<Skull size={13} />}
            onClick={() => onAdvanceTask(latestActiveTask.snapshot.task_id, "failed")}
          >
            {t.devSim.forceFail}
          </FcButton>
          <FcButton
            size="sm"
            variant="amber"
            icon={<ShieldAlert size={13} />}
            onClick={() => onAdvanceTask(latestActiveTask.snapshot.task_id, "interrupted")}
          >
            {t.devSim.forceInterrupt}
          </FcButton>
        </div>
      ) : (
        <span style={{ color: "var(--ink-muted)" }}>{t.devSim.noActiveTask}</span>
      )}
    </aside>
  );
}
