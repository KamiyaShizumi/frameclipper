// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { TaskRecord } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcDialog } from "./ui/index.ts";

export interface TaskLogDialogProps {
  task: TaskRecord | null;
  onClose: () => void;
}

export function TaskLogDialog({ task, onClose }: TaskLogDialogProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  if (!task) return null;
  const snap = task.snapshot;

  const logText = [
    `Task: ${snap.task_id}`,
    `Plan: ${snap.plan_id}`,
    `Phase: ${snap.phase} (seq ${snap.sequence})`,
    ...(snap.result
      ? [
          `Validation: ${snap.result.validation}`,
          `Global Numbers: ${snap.result.global_numbers.join(", ")}`,
          `Outputs: ${snap.result.output_paths.join(", ")}`,
        ]
      : []),
    ...task.logs,
  ].join("\n");

  const copyLog = async () => {
    try {
      await navigator.clipboard?.writeText(logText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // ignore
    }
  };

  return (
    <FcDialog
      open={Boolean(task)}
      onClose={onClose}
      closeLabel={t.close}
      wide
      title={`${t.tasks.viewLog} - ${snap.task_id}`}
      footer={
        <>
          <FcButton icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => void copyLog()}>
            {copied ? t.copied : t.tasks.copyLog}
          </FcButton>
          <FcButton variant="aqua" onClick={onClose}>
            {t.close}
          </FcButton>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {snap.result && (
          <div className="fc-alert fc-alert--jade">
            <strong>{snap.result.validation === "simulated" ? t.tasks.simulatedNotice : t.tasks.writtenFiles}</strong>
            <div>
              {t.tasks.validationLabel}:{" "}
              <span className="fc-mono">
                {snap.result.validation === "simulated" ? t.tasks.validationSimulated
                  : snap.result.validation === "deep" ? t.exportPanel.validationDeep : t.exportPanel.validationDefault}
              </span>
            </div>
            <div>
              {t.tasks.globalNumbers}: <span className="fc-mono">{snap.result.global_numbers.join(", ")}</span>
            </div>
            <div>
              {t.tasks.outputPaths}: <span className="fc-mono">{snap.result.output_paths.join(", ")}</span>
            </div>
          </div>
        )}
        <pre
          className="fc-mono"
          style={{
            margin: 0,
            padding: 10,
            borderRadius: 6,
            background: "var(--bg-viewport)",
            color: "var(--ink-inverse)",
            fontSize: 11,
            maxHeight: 260,
            overflow: "auto",
          }}
        >
          {logText}
        </pre>
      </div>
    </FcDialog>
  );
}
