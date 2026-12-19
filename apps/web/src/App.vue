<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { navigate, sceneIdFromLocation } from "./navigation";
import HomeView from "./views/HomeView.vue";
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
  window.addEventListener("popstate", syncLocation);
  window.addEventListener("hashchange", syncLocation);
});
onBeforeUnmount(() => {
  window.removeEventListener("popstate", syncLocation);
  window.removeEventListener("hashchange", syncLocation);
});
</script>

<template>
  <div class="app-shell" :class="{ 'editor-shell': route.kind === 'editor' }">
    <header class="topbar">
      <a href="/" class="brand" @click.prevent="goHome">
        <span class="brand-mark"></span>
        <span>XivStrat 站位图</span>
      </a>
      <span class="spacer"></span>
      <span v-if="route.kind === 'viewer'" class="tag">实时预览</span>
      <span v-else-if="route.kind === 'version'" class="tag">固定版本</span>
      <span v-else-if="route.kind === 'editor'" class="tag ok">编辑视图</span>
      <span v-else-if="route.kind === 'manage'" class="tag warn">管理视图</span>
      <button v-if="route.kind !== 'home'" class="btn small" type="button" @click="goHome">返回首页</button>
    </header>

    <HomeView v-if="route.kind === 'home'" :key="`home-${locationKey}`" />
    <ViewerView v-else-if="route.kind === 'viewer'" :key="`s-${route.id}-${locationKey}`" :id="route.id" />
    <ViewerView
      v-else-if="route.kind === 'version'"
      :key="`v-${route.id}-${route.version}-${locationKey}`"
      :id="route.id"
      :version="route.version"
    />
    <EditorView v-else-if="route.kind === 'editor'" :key="`e-${route.id}-${locationKey}`" :id="route.id" />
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

<style scoped>
.app-shell.editor-shell { height: 100dvh; display: flex; flex-direction: column; overflow: hidden; }
.app-shell.editor-shell > .topbar { flex: 0 0 auto; position: relative; }
@media (max-width: 980px) {
  .app-shell.editor-shell { height: auto; min-height: 100dvh; overflow: visible; }
}
</style>
