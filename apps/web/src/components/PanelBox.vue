<script setup lang="ts">
import { ref } from "vue";

const props = withDefaults(defineProps<{ title: string; defaultOpen?: boolean }>(), {
  defaultOpen: true,
});

const open = ref(props.defaultOpen);
</script>

<template>
  <section class="panel-box">
    <div class="panel-box-head">
      <button
        type="button"
        class="panel-title-btn"
        :aria-expanded="open"
        @click="open = !open"
      >
        <span class="panel-chevron" aria-hidden="true">{{ open ? "▾" : "▸" }}</span>
        <h2>{{ title }}</h2>
      </button>
      <div v-if="$slots.actions" class="panel-box-actions"><slot name="actions" /></div>
    </div>
    <div v-show="open" class="panel-box-body"><slot /></div>
  </section>
</template>

<style scoped>
.panel-box { min-width: 0; }
.panel-box-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; min-height: 24px; }
.panel-title-btn { display: inline-flex; align-items: center; gap: 4px; border: none; background: transparent; padding: 0; cursor: pointer; color: inherit; border-radius: 4px; }
.panel-title-btn:hover { color: var(--accent-strong); }
.panel-title-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.panel-title-btn h2 { margin: 0; font-size: 15px; }
.panel-chevron { color: var(--muted); font-size: 12px; width: 12px; flex-shrink: 0; }
.panel-box-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; min-width: 0; }
.panel-box-body { min-width: 0; }
</style>
