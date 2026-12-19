import { resolve } from "node:path";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? "8787");
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = resolve(process.env.DATA_DIR ?? "data");
const webRoot = process.env.WEB_ROOT ? resolve(process.env.WEB_ROOT) : undefined;

const app = createApp({
  dataDir,
  webRoot,
  saveDelayMs: Number(process.env.SAVE_DELAY_MS ?? "1500"),
  roomIdleMs: Number(process.env.ROOM_IDLE_MS ?? "30000"),
});

app
  .listen(port, host)
  .then((actualPort) => {
    console.log(`[server] listening on http://${host}:${actualPort}`);
    console.log(`[server] data directory: ${dataDir}`);
  })
  .catch((error) => {
    console.error("[server] failed to start", error);
    process.exit(1);
  });

let shuttingDown = false;
function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, flushing rooms...`);
  app
    .close()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error("[server] shutdown failed", error);
      process.exit(1);
    });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
