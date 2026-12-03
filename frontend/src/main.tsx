// SPDX-License-Identifier: GPL-3.0-or-later

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/workspace.css";
import { App } from "./App.tsx";
import { resolveHostBootstrap, type HostWindow } from "./core/hostBootstrap.ts";
import { getDictionary } from "./i18n/index.tsx";

const hostBootstrap = resolveHostBootstrap(window as HostWindow);
const startupText = getDictionary(navigator.language.startsWith("zh") ? "zh-CN" : "en");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {hostBootstrap.transport || import.meta.env.DEV
      ? <App {...hostBootstrap} />
      : <main className="fc-startup-status" role="alert">{startupText.mediaOpen.hostMissing}</main>}
  </StrictMode>,
);
