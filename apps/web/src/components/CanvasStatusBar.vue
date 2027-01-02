<script setup lang="ts">
import { useEditorContext } from "../composables/editorContext";
import { MAX_WAYPOINTS } from "../pathGeometry";

defineProps<{ sameFrameEditorCount: number }>();

const {
  scene,
  isLite,
  isDirty,
  localMode,
  localStored,
  synced,
  sortedKeyframes,
  selectedObjectIds,
  selectedObject,
  path,
  playback,
  snapEnabled,
  previewOffset,
  viewport,
} = useEditorContext();
</script>

<template>
  <div v-if="path.editing && path.segment" class="canvas-status glass-bar path-status">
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
  <div v-else class="canvas-status glass-bar">
    <span class="mono">{{ scene?.arena.width }} × {{ scene?.arena.height }}</span>
    <span v-if="playback.playing.value">正在播放 · 点击画布对象可随时暂停接管 · Space 暂停</span>
    <span v-else-if="playback.isBetweenKeyframes.value && playback.nearbyAutoSnapKeyframe.value">
      靠近关键帧（{{ (playback.nearbyAutoSnapKeyframe.value.atMs / 1000).toFixed(2) }} s）· 拖动将自动吸附
    </span>
    <span v-else-if="playback.isBetweenKeyframes.value">停在中间时刻 · 拖动或编辑属性将自动插过渡帧</span>
    <span v-else-if="previewOffset">移动 {{ previewOffset.x }}, {{ previewOffset.y }}</span>
    <span v-else-if="selectedObjectIds.length > 1">已选 {{ selectedObjectIds.length }} 个对象</span>
    <span v-else-if="sameFrameEditorCount">{{ sameFrameEditorCount }} 位协作者在同一帧</span>
    <template v-else>
      <span v-if="selectedObject && sortedKeyframes.length < 2">添加关键帧后可绘制路径</span>
      <span v-else-if="snapEnabled" class="gesture">吸附到网格交点 · 按住 Alt 自由移动</span>
      <span v-else class="gesture">拖动对象调整站位 · Shift 多选 · ? 快捷键</span>
      <span class="mobile-status">{{ isLite ? (isDirty ? '未保存' : '已保存') : (localMode ? (localStored ? '本标签页暂存' : '无法暂存，请导出') : (synced ? '已连接' : '正在重连')) }}</span>
    </template>
    <span class="zoom-controls" role="group" aria-label="画布缩放">
      <button type="button" class="zoom-btn" title="缩小 (-)" aria-label="缩小画布" @click="viewport.zoomOut()">−</button>
      <button type="button" class="zoom-btn mono" title="点击重置缩放与平移 (0)" aria-label="重置视图" @click="viewport.resetViewport()">{{ viewport.zoomPercent.value }}%</button>
      <button type="button" class="zoom-btn" title="放大 (+)" aria-label="放大画布" @click="viewport.zoomIn()">+</button>
    </span>
  </div>
</template>

<style scoped>
.canvas-status {
  position: relative;
  z-index: 15;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--muted);
  margin: 0;
  padding: 3px 12px;
  border-radius: 999px;
  max-width: 100%;
}
.zoom-controls { display: inline-flex; align-items: center; gap: 2px; flex: none; }
.zoom-btn { border: 1px solid transparent; background: transparent; color: var(--muted); border-radius: 4px; padding: 1px 5px; font-size: 11px; line-height: 18px; cursor: pointer; }
.zoom-btn:hover { background: var(--surface-soft); border-color: var(--border); color: var(--text); }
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
