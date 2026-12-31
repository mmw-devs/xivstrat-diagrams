<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    value: number | string;
    min?: number;
    max?: number;
    step?: number;
    placeholder?: string;
    disabled?: boolean;
  }>(),
  { step: 1 },
);

const emit = defineEmits<{ change: [value: string] }>();

const text = ref("");
const inputRef = ref<HTMLInputElement | null>(null);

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

async function emitChange(value: string): Promise<void> {
  text.value = value;
  emit("change", value);
  await nextTick();
  // 校验拒绝后外部 props.value 不变，自动回显有效值。
  const expected = formatPropValue(props.value);
  if (text.value !== expected) text.value = expected;
}

function onInputChange(event: Event): void {
  emitChange((event.target as HTMLInputElement).value);
}

function nudge(direction: 1 | -1): void {
  if (props.disabled) return;
  const raw = inputRef.value?.value ?? text.value;
  const parsed = Number(raw);
  const base = raw.trim() === "" || !Number.isFinite(parsed) ? (props.min ?? 0) - direction * (props.step ?? 1) : parsed;
  let next = base + direction * (props.step ?? 1);
  if (props.min !== undefined) next = Math.max(props.min, next);
  if (props.max !== undefined) next = Math.min(props.max, next);
  emitChange(String(Math.round(next * 10000) / 10000));
}
</script>

<template>
  <div class="stepper" :class="{ disabled }">
    <button
      type="button"
      class="stepper-btn"
      :disabled="disabled || (min !== undefined && Number(text) <= min)"
      :aria-label="`减少 ${step}`"
      @click="nudge(-1)"
    >−</button>
    <input
      ref="inputRef"
      class="input stepper-input"
      type="number"
      :min="min"
      :max="max"
      :step="step"
      :placeholder="placeholder"
      :disabled="disabled"
      :value="text"
      @input="text = ($event.target as HTMLInputElement).value"
      @change="onInputChange"
    />
    <button
      type="button"
      class="stepper-btn"
      :disabled="disabled || (max !== undefined && Number(text) >= max)"
      :aria-label="`增加 ${step}`"
      @click="nudge(1)"
    >+</button>
  </div>
</template>

<style scoped>
.stepper { display: flex; align-items: stretch; gap: 0; }
.stepper-input { flex: 1; min-width: 0; border-radius: 0; text-align: center; -moz-appearance: textfield; appearance: textfield; }
.stepper-input::-webkit-outer-spin-button, .stepper-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.stepper-btn { flex-shrink: 0; width: 26px; border: 1px solid var(--border); background: var(--surface-soft); cursor: pointer; font-size: 14px; line-height: 1; color: inherit; }
.stepper-btn:first-child { border-radius: 6px 0 0 6px; border-right: none; }
.stepper-btn:last-child { border-radius: 0 6px 6px 0; border-left: none; }
.stepper-btn:hover:not(:disabled) { background: var(--accent-soft); }
.stepper-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.stepper.disabled { opacity: 0.6; }
</style>
