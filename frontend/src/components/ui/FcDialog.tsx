// SPDX-License-Identifier: GPL-3.0-or-later

import React, { useEffect, useId } from "react";
import { X } from "lucide-react";
import { FcButton } from "./FcButton.tsx";

export interface FcDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  closeLabel: string;
  wide?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function FcDialog({
  open,
  title,
  onClose,
  closeLabel,
  wide = false,
  footer,
  children,
}: FcDialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fc-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`fc-dialog ${wide ? "fc-dialog--wide" : ""}`.trim()}
      >
        <div className="fc-dialog__header">
          <h2 id={titleId} className="fc-dialog__title">
            {title}
          </h2>
          <FcButton variant="ghost" size="sm" aria-label={closeLabel} onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </FcButton>
        </div>
        <div className="fc-dialog__body">{children}</div>
        {footer && <div className="fc-dialog__footer">{footer}</div>}
      </div>
    </div>
  );
}
