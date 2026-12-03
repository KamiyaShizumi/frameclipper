// SPDX-License-Identifier: GPL-3.0-or-later

import type { ShortcutActionId, StepGear } from "./contract.ts";

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = {
  step_1: "KeyQ",
  step_2: "KeyW",
  step_4: "KeyE",
  step_8: "KeyR",
  step_12: "KeyT",
  step_24: "KeyY",
  step_30: "KeyU",
  step_prev: "ArrowLeft",
  step_next: "ArrowRight",
  play_pause: "Space",
  jump_first: "Home",
  jump_last: "End",
  mark_in: "KeyI",
  mark_out: "KeyO",
  jump_dialog: "Ctrl+KeyG",
  preflight: "Ctrl+KeyE",
  open_file: "Ctrl+KeyO",
  toggle_fullscreen: "F11",
};

export const SHORTCUT_ORDER: readonly ShortcutActionId[] = [
  "step_1",
  "step_2",
  "step_4",
  "step_8",
  "step_12",
  "step_24",
  "step_30",
  "step_prev",
  "step_next",
  "play_pause",
  "jump_first",
  "jump_last",
  "mark_in",
  "mark_out",
  "jump_dialog",
  "preflight",
  "open_file",
  "toggle_fullscreen",
];

export const GEAR_SHORTCUT_MAP: Record<StepGear, ShortcutActionId> = {
  1: "step_1",
  2: "step_2",
  4: "step_4",
  8: "step_8",
  12: "step_12",
  24: "step_24",
  30: "step_30",
};

export function resolveShortcuts(overrides: Record<string, string> | undefined): Record<ShortcutActionId, string> {
  const merged: Record<ShortcutActionId, string> = { ...DEFAULT_SHORTCUTS };
  if (!overrides) return merged;
  for (const action of SHORTCUT_ORDER) {
    const val = overrides[action];
    if (typeof val === "string" && val.trim().length > 0) {
      merged[action] = val.trim();
    }
  }
  return merged;
}

export function isEditableOrComposing(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return true;
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return true;
  if (target.isContentEditable) return true;
  if (target.closest("[data-fc-text-input='true']")) return true;
  return false;
}

export function eventToCombo(event: KeyboardEvent): string | null {
  const code = event.code;
  if (
    code === "ControlLeft" ||
    code === "ControlRight" ||
    code === "ShiftLeft" ||
    code === "ShiftRight" ||
    code === "AltLeft" ||
    code === "AltRight" ||
    code === "MetaLeft" ||
    code === "MetaRight"
  ) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  if (event.metaKey) parts.push("Meta");
  parts.push(code);
  return parts.join("+");
}

export function matchShortcutAction(
  event: KeyboardEvent,
  bindings: Record<ShortcutActionId, string>,
  actions = SHORTCUT_ORDER,
): ShortcutActionId | null {
  const combo = eventToCombo(event);
  if (!combo) return null;
  for (const action of actions) {
    if (bindings[action] === combo) {
      return action;
    }
  }
  return null;
}

export function detectShortcutConflicts(
  bindings: Record<ShortcutActionId, string>,
  actions = SHORTCUT_ORDER,
): Record<string, ShortcutActionId[]> {
  const byCombo = new Map<string, ShortcutActionId[]>();
  for (const action of actions) {
    const combo = bindings[action];
    const list = byCombo.get(combo) ?? [];
    list.push(action);
    byCombo.set(combo, list);
  }
  const conflicts: Record<string, ShortcutActionId[]> = {};
  for (const [combo, actions] of byCombo.entries()) {
    if (actions.length > 1) conflicts[combo] = actions;
  }
  return conflicts;
}

export const PREVIEW_SHORTCUTS = SHORTCUT_ORDER.filter((action) =>
  action !== "mark_in" && action !== "mark_out" && action !== "preflight",
);

export function formatShortcutLabel(combo: string): string {
  return combo
    .replace(/^Key([A-Z])$/, "$1")
    .replace(/\+Key([A-Z])$/, "+$1")
    .replace(/^Digit(\d)$/, "$1")
    .replace(/\+Digit(\d)$/, "+$1")
    .replace("ArrowLeft", "←")
    .replace("ArrowRight", "→")
    .replace("ArrowUp", "↑")
    .replace("ArrowDown", "↓");
}
