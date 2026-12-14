// SPDX-License-Identifier: GPL-3.0-or-later

void (async () => {
  async function waitFor(get, label) {
    const until = performance.now() + 45_000;
    while (performance.now() < until) {
      const result = get();
      if (result) return result;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Timed out waiting for ${label}`);
  }

  const fixture = window.__frameClipperFixture;
  const separator = fixture.lastIndexOf("\\");
  const directory = fixture.slice(0, separator);
  const filename = fixture.slice(separator + 1);
  const image = () => document.querySelector('main img[src^="blob:"], .fc-preview img[src^="blob:"], img[src^="blob:"]');
  const started = performance.now();
  try {
    const open = await waitFor(() => document.querySelector(".fc-topbar__actions button"), "the React workspace");
    const scheme = window.__frameClipperExpectedScheme;
    await waitFor(() => getComputedStyle(document.documentElement).colorScheme === scheme, "the selected appearance");
    if (document.querySelector(".fc-badge--mock, .fc-devsim") ||
        !document.querySelector(".fc-panel--right input[readonly]")) {
      throw new Error("The Windows workspace exposed fixture controls");
    }
    document.querySelector(".fc-stage__empty .fc-btn").click();
    const input = await waitFor(() => document.querySelector('[role="dialog"] input.fc-mono'), "the file picker");
    await waitFor(() => document.querySelector('[role="listbox"] [role="option"]'), "the initial directory listing");
    const enterPath = (value) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('[role="dialog"] .fc-input-group button').click();
    };
    enterPath(directory);
    await waitFor(
      () => [...document.querySelectorAll('[role="listbox"] [role="option"]')]
        .find((row) => row.textContent.includes(filename)),
      "the Unicode fixture in the file picker",
    );
    enterPath(fixture);
    const option = await waitFor(
      () => [...document.querySelectorAll('[role="listbox"] [role="option"][aria-selected="true"]')]
        .find((row) => row.textContent.includes(filename)),
      "the selection from a full file path",
    );
    option.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await waitFor(() => document.querySelector(".fc-media-progress [role=progressbar]"), "media loading feedback");
    const first = await waitFor(() => image()?.naturalWidth && image(), "the first real decoded frame");
    const firstUrl = first.src;
    const firstMs = Math.round(performance.now() - started);
    const digest = async (url) => {
      const bytes = await (await fetch(url)).arrayBuffer();
      return { bytes: bytes.byteLength, hash: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))) };
    };
    const firstHash = await digest(firstUrl);
    const stepStarted = performance.now();
    document.activeElement?.blur();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight", bubbles: true }));
    const second = await waitFor(() => image()?.naturalWidth && image().src !== firstUrl && image(), "the next decoded frame");
    const stepMs = Math.round(performance.now() - stepStarted);
    const secondHash = await digest(second.src);
    if (firstHash.hash.join() === secondHash.hash.join() || second.naturalWidth !== 640 || second.naturalHeight !== 360) {
      throw new Error("The expected frame change or preview size was missing");
    }
    if (Math.min(firstHash.bytes, secondHash.bytes) <= 128 * 1024) {
      throw new Error("The fixture did not exercise a multi-chunk transfer");
    }
    const compact = innerWidth <= 850;
    if (compact) {
      const previewPane = document.querySelector(".fc-panel--left").getBoundingClientRect();
      const exportPane = document.querySelector(".fc-panel--right").getBoundingClientRect();
      if (exportPane.top < previewPane.bottom || document.documentElement.scrollWidth > innerWidth) {
        throw new Error("The compact window did not stack the panes within its width");
      }
    } else {
      const divider = document.querySelector('.fc-splitter[role="separator"]');
      const ratio = Number(divider.getAttribute("aria-valuenow"));
      divider.focus();
      divider.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight", bubbles: true }));
      await waitFor(() => Number(divider.getAttribute("aria-valuenow")) > ratio, "the keyboard pane adjustment");
    }
    const canvas = document.querySelector(".fc-stage__canvas").getBoundingClientRect();
    const imageRect = second.getBoundingClientRect();
    if (imageRect.width <= 0 || imageRect.height <= 0 || imageRect.left < canvas.left || imageRect.top < canvas.top ||
        imageRect.right > canvas.right || imageRect.bottom > canvas.bottom) {
      throw new Error("The fitted image is outside the preview area");
    }
    const actions = document.querySelectorAll(".fc-topbar__actions button");
    const restoredLocale = actions[1].textContent.includes("中文");
    if (compact && !restoredLocale) throw new Error("The saved language was not restored after restart");
    if (!restoredLocale) actions[1].click();
    await waitFor(() => actions[1].textContent.includes("中文"), "the saved English locale");
    actions[3].click();
    const version = await waitFor(
      () => document.querySelector('[role="dialog"]')?.textContent.match(/\d+\.\d+\.\d+\.\d{3} \(\d{4}\.\d{2}\)/)?.[0],
      "the build version in About",
    );
    const about = document.querySelector('[role="dialog"]');
    if (!about.textContent.includes("Copyright (C) 2026 KamiyaShizumi")) {
      throw new Error("The copyright notice was missing");
    }
    about.querySelector(".fc-dialog__header button")?.click();
    if (document.querySelector('[role="dialog"]')) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
    await waitFor(() => !document.querySelector('[role="dialog"]'), "About closed");
    const right = document.querySelector(".fc-panel--right");
    const button = (root, label) => [...root.querySelectorAll("button")].find((item) => item.innerText.trim().includes(label));
    const output = directory + "\\export-verification";
    const choose = button(right, "Browse");
    if (!choose) throw new Error("The export directory control is missing");
    choose.click();
    const picker = await waitFor(() => document.querySelector('[role="dialog"] input.fc-mono'), "output picker");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(picker, output);
    picker.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector('[role="dialog"] .fc-input-group button').click();
    await waitFor(() => [...document.querySelectorAll('[role="dialog"] input')].some((field) =>
      field.readOnly && field.value.toLowerCase() === output.toLowerCase()) ||
      document.querySelector('[role="dialog"] [role="listbox"]')?.textContent.includes("export verification directory ready"),
      "output directory listed");
    button(document.querySelector('[role="dialog"]'), "Select This Directory").click();
    const destination = await waitFor(() => right.querySelector('input[readonly]')?.value, "export destination");
    if (destination.toLowerCase() !== output.toLowerCase()) throw new Error("The output directory was not selected");
    const clipTab = await waitFor(() => button(right, "Video Clip"), "the video clip tab");
    clipTab.click();
    const clipEnd = await waitFor(() => right.querySelector('input[aria-label="End"]'), "the clip end field");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(clipEnd, "2");
    clipEnd.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise(requestAnimationFrame);
    await waitFor(() => right.innerText.includes("This source cannot be stream-copied as a clip")
      && button(right, "Run Preflight")?.disabled, "ineligible clip guard");
    if (button(right, "Start Export")) throw new Error("The ineligible clip exposed a start button");
    button(right, "Still Image").click();
    await waitFor(() => !right.querySelector('input[aria-label="End"]'), "still-image controls restored");
    let task;
    chrome.webview.addEventListener("message", ({ data }) => {
      if (data?.kind === "rpc_response" && data.ok && data.result?.task_id) task = data.result;
    });
    button(right, "Run Preflight").click();
    const confirm = await waitFor(() => right.querySelector(".fc-card--plan-needs_confirmation"), "real export plan");
    const start = button(confirm, "Start Export");
    if (!start?.disabled) throw new Error("Unapproved export was enabled");
    const checks = [...confirm.querySelectorAll('[role="checkbox"]')];
    if (checks.length !== 2) throw new Error("Expected two conversion and metadata confirmations");
    checks.forEach((item) => item.click());
    await waitFor(() => !start.disabled, "confirmed export");
    start.click();
    await waitFor(() => task?.phase === "succeeded" && task.result?.output_paths.length === 1, "exported PNG");
    await waitFor(() => right.innerText.includes("Files written"), "real export result label");
    if (right.innerText.includes("Simulated export complete")) throw new Error("A real export was shown as simulated");
    await waitFor(() => !document.querySelector(".fc-media-progress"), "the short fixture index to finish in the background");
    window.__frameClipperVerification = { ok: true, first_frame_ms: firstMs, next_frame_ms: stepMs,
      width: second.naturalWidth, height: second.naturalHeight, preview_changed: true, picker: true,
      preview_bytes: secondHash.bytes, bounded_preview: true, keyboard_pane_resize: !compact,
      compact, viewport: [innerWidth, innerHeight], restored_locale: restoredLocale,
      full_file_path: true, locale: "en", version, scheme, opening_progress: true, copyright: true,
      export_path: task.result.output_paths[0], export_confirmations: checks.length,
      clip_tab_and_preflight: true };
  } catch (error) {
    window.__frameClipperVerification = { ok: false, error: String(error), page: document.body.innerText.slice(0, 1400) };
  }
})();
