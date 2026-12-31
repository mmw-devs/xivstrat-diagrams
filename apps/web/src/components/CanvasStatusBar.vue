<script setup lang="ts">
import { useEditorContext } from "../composables/editorContext";
import { MAX_WAYPOINTS } from "../pathGeometry";

defineProps<{ sameFrameEditorCount: number }>();

const {
  scene,
  localMode,
  localStored,
  synced,
  sortedKeyframes,
  selectedObjectIds,
  selectedObject,
  path,
  snapEnabled,
  previewOffset,
} = useEditorContext();
</script>

<template>
  <div v-if="path.editing && path.segment" class="canvas-status path-status">
    <span v-if="path.unavailable">{{ path.unavailable }}</span>
    <span v-else-if="!path.segment.visible">上一帧对象已隐藏，试播时移动过程不可见</span>
    <span v-else-if="path.tool === 'draw'">按住拖动重画整段，松手设为终点</span>
    <span v-else-if="path.segment.via.length >= MAX_WAYPOINTS">已达上限，可拖动或删除编号点</span>
    <span v-else>点空白加点 · 点线段插入 · 拖动编号点或终点</span>
    <label class="point-count mono" title="重叠时可选择要拖动的点">
      {{ path.segment.via.length }}/{{ MAX_WAYPOINTS }}
      <template v-if="path.segment.via.length && path.tool === 'points'">
        <span aria-hidden="true">▾</span>
        <select v-model.number="path.selected" aria-label="选择路径控制点" @change="($event.target as HTMLSelectElement).blur()">
          <option :value="-1">终点</option>
          <option v-for="(point, i) in path.segment.via" :key="i" :value="i">途经点 {{ i + 1 }} ({{ point.join('，') }})</option>
        </select>
      </template>
    </label>
  </div>
  <div v-else class="canvas-status">
    <span class="mono">{{ scene?.arena.width }} × {{ scene?.arena.height }}</span>
    <span v-if="previewOffset">移动 {{ previewOffset.x }}, {{ previewOffset.y }}</span>
    <span v-else-if="selectedObjectIds.length > 1">已选 {{ selectedObjectIds.length }} 个对象</span>
    <span v-else-if="sameFrameEditorCount">{{ sameFrameEditorCount }} 位协作者在同一帧</span>
    <template v-else>
      <span v-if="selectedObject && sortedKeyframes.length < 2">添加关键帧后可绘制路径</span>
      <span v-else-if="snapEnabled" class="gesture">吸附到网格交点 · 按住 Alt 自由移动</span>
      <span v-else class="gesture">拖动对象调整站位 · Shift 多选</span>
      <span class="mobile-status">{{ localMode ? (localStored ? '本标签页暂存' : '无法暂存，请导出') : (synced ? '已连接' : '正在重连') }}</span>
    </template>
  </div>
</template>

<style scoped>
.canvas-status { display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: var(--muted); margin: 7px 16px; }
.path-status { gap: 5px; }
.point-count { position: relative; padding-inline: 4px; }
.point-count:has(select) { text-decoration: underline dotted; text-underline-offset: 3px; }
.point-count select { position: absolute; inset: -6px 0; width: 100%; height: calc(100% + 12px); opacity: 0; cursor: pointer; }
.point-count:focus-within { outline: 2px solid var(--accent); }
.path-status .mono { color: var(--accent-strong); white-space: nowrap; }
@container (max-width: 570px) {
  .path-status { margin: 7px 10px; font-size: 11px; }
}
.mobile-status { display: none; }
@media (max-width: 740px) { .mobile-status { display: inline; } }
@media (max-width: 920px) {
  .gesture { display: none; }
}
@media (max-height: 540px) {
  .canvas-status { display: none; }
}
</style>
