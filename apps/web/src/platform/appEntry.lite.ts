import type { EditorHost } from "./host.ts";
import { createLiteHost } from "./liteHost.ts";
import { createTauriHost, isTauriRuntime } from "./tauriHost.ts";

export { default as RootApp } from "../App.lite.vue";

export function createRootHost(): EditorHost {
  return isTauriRuntime() ? createTauriHost() : createLiteHost();
}
