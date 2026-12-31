<script setup lang="ts">
import { navigate } from "../navigation";

function openWorkspace() {
  if (window.location.pathname !== "/") navigate("/");
}
</script>

<template>
  <a class="brand" href="/" @click.prevent="openWorkspace" aria-label="mmwPlan 首页" title="回到本地工作区">
    <span>mmwPlan</span>
  </a>
</template>
