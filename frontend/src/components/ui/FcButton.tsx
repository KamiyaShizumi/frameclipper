// SPDX-License-Identifier: GPL-3.0-or-later

import React from "react";

export type FcButtonVariant =
  | "aqua"
  | "secondary"
  | "jade"
  | "jade-outline"
  | "amber"
  | "danger"
  | "ghost"
  | "hud"
  | "hud-active";
export type FcButtonSize = "sm" | "md";

export interface FcButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "title"> {
  variant?: FcButtonVariant;
  size?: FcButtonSize;
  icon?: React.ReactNode;
}

export const FcButton = React.forwardRef<HTMLButtonElement, FcButtonProps>(
  ({ variant = "secondary", size = "sm", icon, className = "", children, type = "button", ...rest }, ref) => {
    const variantClass = variant === "secondary" ? "" : `fc-btn--${variant}`;
    return (
      <button
        ref={ref}
        type={type}
        className={`fc-btn fc-btn--${size} ${variantClass} ${className}`.trim()}
        {...rest}
      >
        {icon}
        {children}
      </button>
    );
  },
);
FcButton.displayName = "FcButton";
