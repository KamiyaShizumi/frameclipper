// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHORTCUTS,
  detectShortcutConflicts,
  isEditableOrComposing,
  matchShortcutAction,
} from "../core/shortcuts.ts";

describe("keyboard shortcuts and IME guard", () => {
  it("distinguishes Ctrl+KeyO from KeyO", () => {
    const ctrlO = new KeyboardEvent("keydown", { code: "KeyO", ctrlKey: true });
    const plainO = new KeyboardEvent("keydown", { code: "KeyO", ctrlKey: false });
    expect(matchShortcutAction(ctrlO, DEFAULT_SHORTCUTS)).toBe("open_file");
    expect(matchShortcutAction(plainO, DEFAULT_SHORTCUTS)).toBe("mark_out");
  });

  it("blocks shortcuts during IME composition or inside text inputs", () => {
    const composing = new KeyboardEvent("keydown", { code: "KeyQ", isComposing: true });
    expect(isEditableOrComposing(composing)).toBe(true);

    const input = document.createElement("input");
    document.body.appendChild(input);
    const inInput = new KeyboardEvent("keydown", { code: "KeyO", bubbles: true });
    Object.defineProperty(inInput, "target", { value: input });
    expect(isEditableOrComposing(inInput)).toBe(true);
    input.remove();
  });

  it("detects duplicate shortcut bindings", () => {
    const modified = { ...DEFAULT_SHORTCUTS, mark_in: "KeyO" };
    const conflicts = detectShortcutConflicts(modified);
    expect(conflicts.KeyO).toEqual(["mark_in", "mark_out"]);
  });
});
