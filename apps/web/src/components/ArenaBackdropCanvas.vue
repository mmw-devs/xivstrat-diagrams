<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Arena } from "@xivstrat/diagram-core";
import { markAssetUnavailable, resolveBackgroundUrl } from "../assets";
import { drawArenaBackdrop } from "../canvas/backdrop";
import { DEFAULT_STAGE_THEME, type StageTheme } from "../canvas/theme";
import { GRID_DIVISIONS } from "../gridSnap";
import { useEditorHost } from "../platform/host";
import { isLocalAssetId } from "../platform/localAssets";

const props = withDefaults(
  defineProps<{
    arena: Arena;
    theme?: StageTheme;
    showGrid?: boolean;
    showSnapGrid?: boolean;
    gridDivisions?: number;
    zoom?: number;
  }>(),
  {
    theme: DEFAULT_STAGE_THEME,
    showGrid: true,
    showSnapGrid: false,
    gridDivisions: GRID_DIVISIONS,
    zoom: 1,
  },
);

const emit = defineEmits<{
  backgroundLoaded: [loaded: boolean];
}>();

const host = useEditorHost();
const canvasRef = ref<HTMLCanvasElement | null>(null);
const canvasSize = ref({ width: 0, height: 0, dpr: 1 });
const imageTick = ref(0);
const localResolvedUrl = ref<string | undefined>(undefined);
let resolveSeq = 0;

interface CachedImage {
  status: "loading" | "loaded" | "error";
  image: HTMLImageElement;
}

const imageCache = new Map<string, CachedImage>();
let observer: ResizeObserver | null = null;
let lastReportedLoaded: boolean | null = null;

function reportLoaded(loaded: boolean): void {
  if (lastReportedLoaded === loaded) return;
  lastReportedLoaded = loaded;
  emit("backgroundLoaded", loaded);
}

function ensureImage(url: string, isExternal: boolean): HTMLImageElement | null {
  const cached = imageCache.get(url);
  if (cached) {
    return cached.status === "loaded" ? cached.image : null;
  }
  const image = new Image();
  if (isExternal) image.crossOrigin = "anonymous";
  image.decoding = "async";
  const entry: CachedImage = { status: "loading", image };
  imageCache.set(url, entry);
  image.onload = () => {
    entry.status = "loaded";
    imageTick.value += 1;
  };
  image.onerror = () => {
    entry.status = "error";
    imageCache.delete(url);
    if (isExternal) markAssetUnavailable(url);
    imageTick.value += 1;
  };
  image.src = url;
  return null;
}

watch(
  () => props.arena.background?.assetId,
  (rawId) => {
    const seq = ++resolveSeq;
    const id = typeof rawId === "string" ? rawId.trim() : "";
    if (isLocalAssetId(id) && host.resolveLocalAssetUrl) {
      localResolvedUrl.value = undefined;
      void host.resolveLocalAssetUrl(id).then(
        (url) => {
          if (seq !== resolveSeq) return;
          localResolvedUrl.value = url ?? undefined;
        },
        () => {
          if (seq !== resolveSeq) return;
          localResolvedUrl.value = undefined;
        },
      );
    } else {
      localResolvedUrl.value = undefined;
    }
  },
  { immediate: true },
);

const isLocalBackground = computed(() => isLocalAssetId(props.arena.background?.assetId));
const backgroundUrl = computed(() =>
  isLocalBackground.value
    ? localResolvedUrl.value
    : resolveBackgroundUrl(props.arena.background?.assetId),
);

function draw(): void {
  const canvas = canvasRef.value;
  const { width, height, dpr } = canvasSize.value;
  const extUrl = backgroundUrl.value;
  const extImage = extUrl ? ensureImage(extUrl, !isLocalBackground.value) : null;
  reportLoaded(Boolean(extImage));

  if (!canvas || !(width > 0 && height > 0)) return;

  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  drawArenaBackdrop(ctx, {
    width,
    height,
    backgroundImage: extImage,
    theme: props.theme,
    fillSolidBackdrop: false,
    showGrid: props.showGrid,
    showSnapGrid: props.showSnapGrid,
    gridDivisions: props.gridDivisions,
  });
}

function measure(): void {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const baseWidth = canvas.clientWidth || rect.width;
  const baseHeight = canvas.clientHeight || rect.height;
  const dpr = Math.min((window.devicePixelRatio || 1) * Math.max(1, props.zoom), 4);
  canvasSize.value = { width: baseWidth, height: baseHeight, dpr };
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver !== "undefined" && canvasRef.value) {
    observer = new ResizeObserver(measure);
    observer.observe(canvasRef.value);
  }
  draw();
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

watch(
  () => props.zoom,
  () => {
    measure();
  },
);

watch(
  [
    () => props.arena.width,
    () => props.arena.height,
    () => props.theme,
    backgroundUrl,
    () => props.showGrid,
    () => props.showSnapGrid,
    () => props.gridDivisions,
    canvasSize,
    imageTick,
  ],
  draw,
  { flush: "post" },
);
</script>

<template>
  <canvas ref="canvasRef" class="arena-backdrop-canvas" aria-hidden="true"></canvas>
</template>

<style scoped>
.arena-backdrop-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}
</style>
