<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import { onAssetError, retryAssets } from "./assets";
import EditorView from "./views/EditorView.vue";

onMounted(() => {
  window.addEventListener("online", retryAssets);
});
onBeforeUnmount(() => {
  window.removeEventListener("online", retryAssets);
});
</script>

<template>
  <div class="app-shell" @error.capture="onAssetError">
    <EditorView id="" />
  </div>
</template>
