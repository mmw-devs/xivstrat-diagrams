declare module "gifenc" {
  export type PaletteColor = [number, number, number] | [number, number, number, number];
  export type GifFormat = "rgb565" | "rgb444" | "rgba4444";

  export interface QuantizeOptions {
    format?: GifFormat;
    oneBitAlpha?: boolean | number;
    clearAlpha?: boolean;
    clearAlphaThreshold?: number;
    clearAlphaColor?: number;
  }

  export interface WriteFrameOptions {
    transparent?: boolean;
    transparentIndex?: number;
    /** 帧延迟，单位毫秒（gifenc 内部按 Math.round(delay / 10) 写入厘秒）。 */
    delay?: number;
    palette?: PaletteColor[] | null;
    /** -1 = 仅播放一次，0 = 无限循环，>0 = 循环次数。 */
    repeat?: number;
    colorDepth?: number;
    dispose?: number;
    first?: boolean;
  }

  export interface GifEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    readonly buffer: ArrayBuffer;
    writeHeader(): void;
    writeFrame(index: Uint8Array, width: number, height: number, opts?: WriteFrameOptions): void;
  }

  export function GIFEncoder(options?: { initialCapacity?: number; auto?: boolean }): GifEncoderInstance;
  export function quantize(
    rgba: Uint8ClampedArray | Uint8Array,
    maxColors: number,
    options?: QuantizeOptions,
  ): PaletteColor[];
  export function applyPalette(
    rgba: Uint8ClampedArray | Uint8Array,
    palette: PaletteColor[],
    format?: GifFormat,
  ): Uint8Array;

  export default GIFEncoder;
}
