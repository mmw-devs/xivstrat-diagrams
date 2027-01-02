import { createGifEncoderSession, type GifEncoderSession } from "./gifCodec.ts";

export type GifWorkerInMessage =
  | { type: "init"; width: number; height: number; repeat?: number }
  | { type: "frame"; buffer: ArrayBuffer; delayMs: number }
  | { type: "finish" };

export type GifWorkerOutMessage =
  | { type: "done"; buffer: ArrayBuffer }
  | { type: "error"; message: string };

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<GifWorkerInMessage>) => void) | null;
  postMessage(message: GifWorkerOutMessage, transfer?: Transferable[]): void;
};

let session: GifEncoderSession | null = null;

workerScope.onmessage = (event: MessageEvent<GifWorkerInMessage>) => {
  try {
    const msg = event.data;
    if (msg.type === "init") {
      session = createGifEncoderSession(msg.width, msg.height, msg.repeat ?? 0);
      return;
    }
    if (msg.type === "frame") {
      if (!session) throw new Error("GIF 编码器尚未初始化");
      const rgba = new Uint8Array(msg.buffer);
      session.addFrame(rgba, msg.delayMs);
      return;
    }
    if (msg.type === "finish") {
      if (!session) throw new Error("GIF 编码器尚未初始化");
      const bytes = session.finish();
      session = null;
      const out = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const message: GifWorkerOutMessage = { type: "done", buffer: out };
      workerScope.postMessage(message, [out]);
    }
  } catch (err) {
    session = null;
    const message: GifWorkerOutMessage = {
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    };
    workerScope.postMessage(message);
  }
};
