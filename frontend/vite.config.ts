// SPDX-License-Identifier: GPL-3.0-or-later

import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const projectRoot = path.resolve(__dirname, "..");

export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [projectRoot],
    },
  },
  resolve: {
    alias: {
      "@contract": path.resolve(projectRoot, "handoff/frontend-v1/contract.ts"),
      "@mock": path.resolve(projectRoot, "handoff/frontend-v1/mock.mjs"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    testTimeout: 15000,
    setupFiles: ["./src/__tests__/setup.ts"],
  },
});
