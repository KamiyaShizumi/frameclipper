// SPDX-License-Identifier: GPL-3.0-or-later

import React from "react";

export type FcBadgeTone = "aqua" | "jade" | "amber" | "crimson" | "slate" | "mock";

export interface FcBadgeProps {
  tone?: FcBadgeTone;
  children: React.ReactNode;
  className?: string;
}

export function FcBadge({ tone = "slate", children, className = "" }: FcBadgeProps) {
  return <span className={`fc-badge fc-badge--${tone} ${className}`.trim()}>{children}</span>;
}
