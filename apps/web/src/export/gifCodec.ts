import * as gifencNs from "gifenc";

type GifencNamespace = Pick<typeof gifencNs, "GIFEncoder" | "applyPalette" | "quantize">;

// Node 运行时加载 gifenc CJS 入口（具名导出挂在 default 对象上），Vite 打包加载 ESM 入口（具名导出在命名空间根）。
const gifencApi: GifencNamespace =
  typeof gifencNs.GIFEncoder === "function"
    ? gifencNs
    : (gifencNs.default as unknown as GifencNamespace);

const { GIFEncoder, applyPalette, quantize } = gifencApi;

export interface GifFrameInput {
  rgba: Uint8ClampedArray | Uint8Array;
  delayMs: number;
}

export interface GifEncoderSession {
  addFrame(rgba: Uint8ClampedArray | Uint8Array, delayMs: number): void;
  finish(): Uint8Array;
}

/**
 * 封装 gifenc 的逐帧量化与 LZW 编码会话。
 * 战斗中途可能突然出现新色块（如红色 AoE 范围），因此默认逐帧生成独立 256 色调色板。
 */
export function createGifEncoderSession(width: number, height: number, repeat = 0): GifEncoderSession {
  const gif = GIFEncoder();
  return {
    addFrame(rgba, delayMs) {
      const safeDelay = Math.max(20, Math.round(delayMs / 10) * 10);
      const palette = quantize(rgba, 256, { format: "rgb565" });
      const index = applyPalette(rgba, palette, "rgb565");
      gif.writeFrame(index, width, height, {
        palette,
        delay: safeDelay,
        repeat,
      });
    },
    finish() {
      gif.finish();
      return gif.bytes().slice();
    },
  };
}

/** 一次性编码多帧 RGBA 数据为 GIF89a 字节数组（便于单测与非 Worker 调用）。 */
export function encodeGifFrames(
  width: number,
  height: number,
  frames: readonly GifFrameInput[],
  repeat = 0,
): Uint8Array {
  const session = createGifEncoderSession(width, height, repeat);
  for (const frame of frames) {
    session.addFrame(frame.rgba, frame.delayMs);
  }
  return session.finish();
}
