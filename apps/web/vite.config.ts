import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import vue from "@vitejs/plugin-vue";

const apiTarget = process.env.XIVSTRAT_API ?? "http://127.0.0.1:8787";
const rootDir = dirname(fileURLToPath(import.meta.url));

function createLiteAliasPlugin(): Plugin {
  const replacements = new Map<string, string>([
    [resolve(rootDir, "src/platform/appEntry.ts"), resolve(rootDir, "src/platform/appEntry.lite.ts")],
    [resolve(rootDir, "src/platform/session.ts"), resolve(rootDir, "src/platform/session.lite.ts")],
    [resolve(rootDir, "src/platform/collabHelpers.ts"), resolve(rootDir, "src/platform/collabHelpers.lite.ts")],
    [resolve(rootDir, "src/platform/RemotePresenceSlot.vue"), resolve(rootDir, "src/platform/EmptySlot.vue")],
    [resolve(rootDir, "src/platform/FilePanelSlot.vue"), resolve(rootDir, "src/platform/LiteFilePanel.vue")],
  ]);

  const tryMatch = (candidate: string): string | null => {
    const direct = replacements.get(candidate);
    if (direct) return direct;
    return replacements.get(`${candidate}.ts`) ?? null;
  };

  return {
    name: "xivstrat-lite-alias",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer) return null;
      const queryIndex = source.indexOf("?");
      const cleanSource = queryIndex >= 0 ? source.slice(0, queryIndex) : source;
      const query = queryIndex >= 0 ? source.slice(queryIndex) : "";
      const cleanImporter = importer.split("?")[0] ?? importer;

      if (!cleanSource.startsWith(".")) return null;
      const target = resolve(dirname(cleanImporter), cleanSource);
      const replaced = tryMatch(target);
      if (!replaced) return null;
      return `${replaced}${query}`;
    },
  };
}

export default defineConfig(({ mode }) => {
  const isLite = mode === "lite";
  return {
    plugins: [...(isLite ? [createLiteAliasPlugin()] : []), vue()],
    define: {
      __XIVSTRAT_LITE__: JSON.stringify(isLite),
    },
    build: { outDir: isLite ? "dist-lite" : "dist" },
    server: {
      port: 5173,
      proxy: {
        "/api": { target: apiTarget, changeOrigin: true },
        "/ws": { target: apiTarget, ws: true, changeOrigin: true },
      },
    },
  };
});
