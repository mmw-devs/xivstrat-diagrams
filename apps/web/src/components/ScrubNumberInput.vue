<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    label: string;
    value: number | string;
    min?: number;
    max?: number;
    step?: number;
    suffix?: string;
    placeholder?: string;
    disabled?: boolean;
    ariaLabel?: string;
  }>(),
  { step: 1 },
);

const emit = defineEmits<{ change: [value: string] }>();

const text = ref("");
const scrubbing = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);

let activeCleanup: (() => void) | null = null;

function formatPropValue(value: number | string): string {
  return value === undefined || value === null || value === "" ? "" : String(value);
}

watch(
  () => props.value,
  (value) => {
    text.value = formatPropValue(value);
  },
  { immediate: true },
);

function clampValue(raw: number): number {
  let next = raw;
  if (props.min !== undefined) next = Math.max(props.min, next);
  if (props.max !== undefined) next = Math.min(props.max, next);
  return Math.round(next * 10000) / 10000;
}

async function emitChange(value: string): Promise<void> {
  text.value = value;
  emit("change", value);
  await nextTick();
  // 校验拒绝后外部 props.value 不变，自动回显有效值。
  const expected = formatPropValue(props.value);
  if (text.value !== expected) text.value = expected;
}

function onInputChange(event: Event): void {
  void emitChange((event.target as HTMLInputElement).value);
}

function onLabelPointerDown(event: PointerEvent): void {
  if (props.disabled || event.button !== 0 || !event.isPrimary) return;
  const labelEl = event.currentTarget as HTMLElement;
  const pointerId = event.pointerId;
  const startX = event.clientX;
  const currentText = inputRef.value?.value ?? text.value;
  const parsed = Number(currentText);
  const baseValue = currentText.trim() !== "" && Number.isFinite(parsed) ? parsed : (props.min ?? 0);
  let moved = false;
  let lastEmitted = formatPropValue(props.value);

  activeCleanup?.();
  labelEl.setPointerCapture(pointerId);

  const onMove = (moveEvent: PointerEvent): void => {
    if (moveEvent.pointerId !== pointerId) return;
    const dx = moveEvent.clientX - startX;
    if (!moved && Math.abs(dx) < 2) return;
    moved = true;
    scrubbing.value = true;
    const stepCount = Math.round(dx / 4);
    const multiplier = moveEvent.shiftKey ? 5 : 1;
    const next = clampValue(baseValue + stepCount * props.step * multiplier);
    const nextStr = String(next);
    if (nextStr !== lastEmitted) {
      lastEmitted = nextStr;
      text.value = nextStr;
      emit("change", nextStr);
    }
  };

  const cleanup = (): void => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    if (labelEl.hasPointerCapture(pointerId)) labelEl.releasePointerCapture(pointerId);
    scrubbing.value = false;
    activeCleanup = null;
  };

  const onUp = (upEvent: PointerEvent): void => {
    if (upEvent.pointerId !== pointerId) return;
    const wasMoved = moved;
    cleanup();
    if (!wasMoved) {
      inputRef.value?.focus();
      inputRef.value?.select();
    } else {
      const expected = formatPropValue(props.value);
      if (text.value !== expected) text.value = expected;
    }
  };

  activeCleanup = cleanup;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  event.preventDefault();
}

onBeforeUnmount(() => {
  activeCleanup?.();
});
</script>

<template>
  <div class="scrub-field" :class="{ disabled, scrubbing }">
    <span
      class="scrub-label"
      :title="`左右拖动微调${label}（按住 Shift ×5），单击输入`"
      @pointerdown="onLabelPointerDown"
    >
      {{ label }}
    </span>
    <input
      ref="inputRef"
      class="scrub-input"
      type="number"
      :min="min"
      :max="max"
      :step="step"
      :placeholder="placeholder"
      :disabled="disabled"
      :aria-label="ariaLabel ?? label"
      :value="text"
      @input="text = ($event.target as HTMLInputElement).value"
      @change="onInputChange"
      @keydown.enter="($event.target as HTMLInputElement).blur()"
    />
    <span v-if="suffix" class="scrub-suffix" aria-hidden="true">{{ suffix }}</span>
  </div>
</template>

<style scoped>
.scrub-field {
  display: flex;
  align-items: center;
  min-width: 0;
  height: 24px;
  padding: 0 5px 0 6px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: rgba(255, 254, 249, 0.78);
  transition: border-color 0.12s, box-shadow 0.12s, background 0.12s;
}
.scrub-field:hover:not(.disabled) {
  border-color: var(--accent-border);
}
.scrub-field:focus-within,
.scrub-field.scrubbing {
  border-color: var(--accent);
  background: #fffef9;
  box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.28);
}
.scrub-field.disabled {
  background: var(--surface-soft);
  color: var(--muted);
  opacity: 0.65;
}
.scrub-label {
  flex: none;
  padding-right: 5px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--muted);
  line-height: 1;
  cursor: ew-resize;
  user-select: none;
  touch-action: none;
  white-space: nowrap;
}
.scrub-field:hover:not(.disabled) .scrub-label,
.scrub-field.scrubbing .scrub-label {
  color: var(--accent-strong);
}
.scrub-field.disabled .scrub-label {
  cursor: not-allowed;
}
.scrub-input {
  flex: 1;
  min-width: 0;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  -moz-appearance: textfield;
  appearance: textfield;
}
.scrub-input::-webkit-outer-spin-button,
.scrub-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.scrub-input::placeholder {
  color: var(--muted);
  opacity: 0.7;
}
.scrub-suffix {
  flex: none;
  padding-left: 1px;
  font-size: 10.5px;
  color: var(--muted);
  line-height: 1;
  user-select: none;
}
</style>
