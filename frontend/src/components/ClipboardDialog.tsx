// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { PreviewResult } from "../core/contract.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcDialog } from "./ui/index.ts";

export interface ClipboardDialogProps {
  open: boolean;
  preview: PreviewResult | null;
  onClose: () => void;
}

export function ClipboardDialog({ open, preview, onClose }: ClipboardDialogProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleConfirm = async () => {
    if (!preview) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(
          `Frame Clipper frame #${preview.frame.number} (stream #${preview.stream_index}, pts=${preview.frame.pts ?? "?"})`,
        );
      }
      setCopied(true);
      setTimeout(() => {
        setCopied(false);
        onClose();
      }, 600);
    } catch {
      onClose();
    }
  };

  return (
    <FcDialog
      open={open}
      onClose={onClose}
      closeLabel={t.close}
      title={t.clipboardDialog.title}
      footer={
        <>
          <FcButton onClick={onClose}>{t.cancel}</FcButton>
          <FcButton
            variant="aqua"
            icon={copied ? <Check size={14} /> : <Copy size={14} />}
            onClick={() => void handleConfirm()}
          >
            {copied ? t.copied : t.clipboardDialog.confirmCopy}
          </FcButton>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <p style={{ margin: 0 }}>{t.clipboardDialog.body}</p>
        <p className="fc-note-muted">{t.clipboardDialog.conversionNote}</p>
      </div>
    </FcDialog>
  );
}
