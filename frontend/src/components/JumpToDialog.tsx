// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";
import type { FrameAddress } from "../core/contract.ts";
import { parseAddressToken } from "../core/time.ts";
import { useI18n } from "../i18n/index.tsx";
import { FcButton, FcDialog, FcSegmented } from "./ui/index.ts";

export interface JumpToDialogProps {
  open: boolean;
  onClose: () => void;
  onJump: (target: FrameAddress) => Promise<string | null>;
}

export function JumpToDialog({ open, onClose, onJump }: JumpToDialogProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<"frame" | "time">("time");
  const [value, setValue] = useState("0.250");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const parsed = parseAddressToken(value, mode);
    if (!parsed.address) {
      const loc = t.formatNotice({ code: parsed.errorCode ?? "invalid_target", details: {} });
      setError(`${loc.title}: ${loc.description}`);
      return;
    }
    const err = await onJump(parsed.address);
    if (err) setError(err);
    else onClose();
  };

  return (
    <FcDialog
      open={open}
      onClose={onClose}
      closeLabel={t.close}
      title={t.jumpDialog.title}
      footer={
        <>
          <FcButton onClick={onClose}>{t.cancel}</FcButton>
          <FcButton variant="aqua" onClick={() => void submit()}>
            {t.jumpDialog.jumpAction}
          </FcButton>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <FcSegmented
          value={mode}
          options={[
            { value: "frame", label: t.jumpDialog.modeFrame },
            { value: "time", label: t.jumpDialog.modeTime },
          ]}
          onChange={setMode}
        />
        <div className="fc-field">
          <label className="fc-field__label" htmlFor="fc-jump-input">
            {t.jumpDialog.inputLabel}
          </label>
          <input
            id="fc-jump-input"
            type="text"
            autoFocus
            data-fc-text-input="true"
            className="fc-input fc-mono"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={mode === "frame" ? t.jumpDialog.placeholderFrame : t.jumpDialog.placeholderTime}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </div>
        {error && (
          <div role="alert" className="fc-alert fc-alert--crimson">
            {error}
          </div>
        )}
      </div>
    </FcDialog>
  );
}
