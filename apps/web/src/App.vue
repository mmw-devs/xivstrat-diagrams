<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { onAssetError, retryAssets } from "./assets";
import { navigate, sceneIdFromLocation } from "./navigation";
import BrandLink from "./components/BrandLink.vue";
import EditorView from "./views/EditorView.vue";
import ViewerView from "./views/ViewerView.vue";
import ManageView from "./views/ManageView.vue";

const locationKey = ref(0);

function syncLocation(): void {
  locationKey.value += 1;
}

const route = computed(() => {
  void locationKey.value;
  return sceneIdFromLocation(window.location.pathname);
});

function goHome(): void {
  navigate("/");
}

onMounted(() => {
  window.addEventListener("online", retryAssets);
  window.addEventListener("popstate", syncLocation);
  window.addEventListener("hashchange", syncLocation);
});
onBeforeUnmount(() => {
  window.removeEventListener("online", retryAssets);
  window.removeEventListener("popstate", syncLocation);
  window.removeEventListener("hashchange", syncLocation);
});
</script>

<template>
  <div class="app-shell" @error.capture="onAssetError">
    <header v-if="route.kind !== 'home' && route.kind !== 'editor'" class="topbar">
      <BrandLink />
      <span class="spacer"></span>
      <button class="btn small" type="button" @click="goHome">返回首页</button>
    </header>

    <EditorView v-if="route.kind === 'home' || route.kind === 'editor'" :key="locationKey" :id="route.id" />
    <ViewerView v-else-if="route.kind === 'viewer'" :key="`s-${route.id}-${locationKey}`" :id="route.id" />
    <ViewerView
      v-else-if="route.kind === 'version'"
      :key="`v-${route.id}-${route.version}-${locationKey}`"
      :id="route.id"
      :version="route.version"
    />
    <ManageView v-else-if="route.kind === 'manage'" :key="`m-${route.id}-${locationKey}`" :id="route.id" />
    <div v-else class="page">
      <div class="card" style="padding: 28px; text-align: center;">
        <h2>页面不存在</h2>
        <p class="muted" style="margin: 8px 0 16px;">链接可能已经失效，或者地址写错了。</p>
        <button class="btn primary" type="button" @click="goHome">回到首页</button>
      </div>
    </div>
  </div>
</template>
