<script setup lang="ts">
import { navigate } from "../navigation";

function openWorkspace() {
  if (window.location.pathname !== "/") navigate("/");
}
</script>

<template>
  <a class="brand" href="/" @click.prevent="openWorkspace" aria-label="XivStrat 站位图首页" title="回到本地工作区">
    <svg width="31" height="33" viewBox="0 0 32 34" fill="currentColor" aria-hidden="true">
      <path d="M16 0 29 8 20 12 16 25 12 12 3 8Z"/>
      <path d="M2 11 10 15 14 30 2 23Z" opacity=".72"/>
      <path d="M30 11 22 15 18 30 30 23Z" opacity=".9"/>
    </svg>
    <span>XivStrat</span>
  </a>
</template>
