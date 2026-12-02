// SPDX-License-Identifier: GPL-3.0-or-later

import React from "react";

export interface FcSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  disabled?: boolean;
}

export function FcSwitch({ checked, onChange, label, disabled = false }: FcSwitchProps) {
  const toggle = () => {
    if (!disabled) onChange(!checked);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className="fc-switch"
      style={{ border: "none", background: "transparent", padding: 0 }}
      onClick={toggle}
    >
      <span className="fc-switch__track" data-checked={checked ? "true" : "false"} aria-hidden="true">
        <span className="fc-switch__thumb" />
      </span>
      <span>{label}</span>
    </button>
  );
}
