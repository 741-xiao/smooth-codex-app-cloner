import type { CodexApi } from "../shared/types";

declare global {
  interface Window {
    codexProfileManager: CodexApi;
    __TAURI_INTERNALS__?: unknown;
  }
}

export {};
