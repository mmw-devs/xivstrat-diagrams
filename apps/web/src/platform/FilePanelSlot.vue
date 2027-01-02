<script setup lang="ts">
import SceneFilePanel from "../components/SceneFilePanel.vue";

defineProps<{ mode: "open" | "new" | "create" }>();
defineEmits<{ done: [] }>();
</script>

<template>
  <SceneFilePanel :mode="mode" />
</template>
