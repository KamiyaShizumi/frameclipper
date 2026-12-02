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

const hostBootstrap = resolveHostBootstrap(window as HostWindow);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App {...hostBootstrap} />
  </StrictMode>,
);
