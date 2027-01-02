<script setup lang="ts">
import { IS_LITE } from "../platform/edition";
import { navigate } from "../navigation";

function openWorkspace() {
  if (!IS_LITE && window.location.pathname !== "/") navigate("/");
}
</script>

<template>
  <span v-if="IS_LITE" class="brand" aria-label="StratBoard Lite">
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="3.5" fill="#2c2a30" />
      <rect x="2" y="18" width="12" height="12" rx="3.5" fill="#cbc5b7" />
      <rect x="18" y="18" width="12" height="12" rx="3.5" fill="#2c2a30" />
      <circle cx="24" cy="8" r="6" fill="#0f766e" />
    </svg>
    <span>StratBoard Lite</span>
  </span>
  <a v-else class="brand" href="/" @click.prevent="openWorkspace" aria-label="StratBoard 首页" title="回到本地工作区">
    <svg width="22" height="22" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="12" height="12" rx="3.5" fill="#2c2a30" />
      <rect x="2" y="18" width="12" height="12" rx="3.5" fill="#cbc5b7" />
      <rect x="18" y="18" width="12" height="12" rx="3.5" fill="#2c2a30" />
      <circle cx="24" cy="8" r="6" fill="#0f766e" />
    </svg>
    <span>StratBoard</span>
  </a>
</template>
