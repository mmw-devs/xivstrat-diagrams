import { computed, ref, watch } from "vue";
import type { Ref } from "vue";
import type { Scene, Transition } from "@xivstrat/diagram-core";
import { renderSceneSvg, sampleScene } from "@xivstrat/diagram-core";
import { resolveActorIconUrls } from "../assets";

export function useEditorSelection(scene: Ref<Scene | null>, uiError: Ref<string>) {
  const selectedKeyframeId = ref("");
  /** 所有选中的对象 ID；最后一个元素是“主选中对象”，属性面板只编辑它。 */
  const selectedObjectIds = ref<string[]>([]);
  const pendingSelectKeyframeId = ref("");

  const selectedObjectId = computed(
    () => selectedObjectIds.value[selectedObjectIds.value.length - 1] ?? "",
  );

  const selectedKeyframe = computed(() => {
    const current = scene.value;
    if (!current) return null;
    return current.keyframes.find((keyframe) => keyframe.id === selectedKeyframeId.value) ?? null;
  });

  const sortedKeyframes = computed(() => {
    const current = scene.value;
    if (!current) return [];
    return [...current.keyframes].sort((a, b) => a.atMs - b.atMs);
  });

  const isFirstKeyframe = computed(() => {
    const k = selectedKeyframe.value;
    return !!k && sortedKeyframes.value[0]?.id === k.id;
  });

  const objects = computed(() => scene.value?.objects ?? []);

  const steps = computed(() => scene.value?.steps ?? []);

  const selectedObjects = computed(() => {
    const current = scene.value;
    if (!current) return [];
    const ids = new Set(selectedObjectIds.value);
    return current.objects.filter((object) => ids.has(object.id));
  });

  const selectedObject = computed(() => {
    const current = scene.value;
    if (!current) return null;
    return current.objects.find((object) => object.id === selectedObjectId.value) ?? null;
  });

  const actorObject = computed(() => {
    const object = selectedObject.value;
    return object && object.kind === "actor" ? object : null;
  });

  const labelObject = computed(() => {
    const object = selectedObject.value;
    return object && object.kind === "label" ? object : null;
  });

  const shapeObject = computed(() => {
    const object = selectedObject.value;
    return object && object.kind === "shape" ? object : null;
  });

  const frame = computed(() => {
    if (!scene.value) return null;
    return sampleScene(scene.value, selectedKeyframe.value?.atMs ?? 0);
  });

  const activePose = computed(() => {
    if (!frame.value || !selectedObjectId.value) return null;
    return frame.value.poses[selectedObjectId.value] ?? null;
  });

  const activeExplicitState = computed(() => {
    const k = selectedKeyframe.value;
    if (!k || !selectedObjectId.value) return null;
    return k.states[selectedObjectId.value] ?? null;
  });

  const activeTransition = computed(() => {
    const k = selectedKeyframe.value;
    if (!k || !selectedObjectId.value) return null;
    return k.transitions?.[selectedObjectId.value] ?? null;
  });

  const transitionMode = computed(() => activeTransition.value?.mode ?? "hold");
  const canEditTransition = computed(
    () => !!selectedKeyframe.value && !isFirstKeyframe.value && !!activeExplicitState.value,
  );

  const canvasSvg = computed(() => {
    if (!scene.value) return "";
    return renderSceneSvg(scene.value, selectedKeyframe.value?.atMs ?? 0, {
      ariaLabel: scene.value.title ?? "站位图",
      roleIconUrls: resolveActorIconUrls,
    });
  });

  let initializedObjectSelection = false;

  watch(scene, (next) => {
    if (!next) return;
    if (
      pendingSelectKeyframeId.value &&
      next.keyframes.some((keyframe) => keyframe.id === pendingSelectKeyframeId.value)
    ) {
      selectedKeyframeId.value = pendingSelectKeyframeId.value;
      pendingSelectKeyframeId.value = "";
    }
    if (!next.keyframes.some((keyframe) => keyframe.id === selectedKeyframeId.value)) {
      selectedKeyframeId.value = sortedKeyframes.value[0]?.id ?? "";
    }
    const aliveIds = new Set(next.objects.map((object) => object.id));
    const aliveSelection = selectedObjectIds.value.filter((id) => aliveIds.has(id));
    if (aliveSelection.length !== selectedObjectIds.value.length) {
      selectedObjectIds.value = aliveSelection;
    }
    if (!initializedObjectSelection) {
      initializedObjectSelection = true;
      if (selectedObjectIds.value.length === 0 && next.objects.length > 0) {
        selectedObjectIds.value = [(next.objects.find((item) => item.id === "MT") ?? next.objects[0]!).id];
      }
    }
  });

  function selectKeyframe(id: string): void {
    selectedKeyframeId.value = id;
  }

  function selectObject(id: string, options: { additive?: boolean } = {}): void {
    if (!id) return;
    if (options.additive) {
      const exists = selectedObjectIds.value.includes(id);
      selectedObjectIds.value = exists
        ? selectedObjectIds.value.filter((item) => item !== id)
        : [...selectedObjectIds.value, id];
    } else {
      selectedObjectIds.value = [id];
    }
    uiError.value = "";
  }

  function selectObjects(ids: string[], options: { additive?: boolean } = {}): void {
    const unique = [...new Set(ids)];
    if (options.additive) {
      const merged = [...selectedObjectIds.value];
      for (const id of unique) {
        if (!merged.includes(id)) merged.push(id);
      }
      selectedObjectIds.value = merged;
    } else {
      selectedObjectIds.value = unique;
    }
    uiError.value = "";
  }

  function clearSelection(): void {
    selectedObjectIds.value = [];
    uiError.value = "";
  }

  function shapeNumber(
    key:
      | "radius"
      | "innerRadius"
      | "outerRadius"
      | "angle"
      | "length"
      | "width"
      | "height"
      | "sides"
      | "count"
      | "spacing"
      | "spokes"
      | "spokeWidth",
  ): number | undefined {
    const object = shapeObject.value;
    if (!object) return undefined;
    return (object as unknown as Record<string, unknown>)[key] as number | undefined;
  }

  return {
    selectedKeyframeId,
    selectedObjectIds,
    selectedObjectId,
    selectedObjects,
    pendingSelectKeyframeId,
    selectedKeyframe,
    sortedKeyframes,
    isFirstKeyframe,
    objects,
    steps,
    selectedObject,
    actorObject,
    labelObject,
    shapeObject,
    frame,
    activePose,
    activeExplicitState,
    activeTransition,
    transitionMode,
    canEditTransition,
    canvasSvg,
    selectKeyframe,
    selectObject,
    selectObjects,
    clearSelection,
    shapeNumber,
  };
}

export type EditorSelection = ReturnType<typeof useEditorSelection>;
