import { ref } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import {
  setSceneTitle as writeSceneTitle,
  syncScene,
  updateArena,
} from "@xivstrat/diagram-editor";
import { applyStructure, type StructureOp } from "../api";
import type { SceneRoom } from "./useSceneRoom";
import type { EditorSelection } from "./useEditorSelection";
import type { TimelinePlaybackState } from "./useTimelinePlayback";
import type { EditorActionDeps, PendingDelete } from "./editorActionShared";
import { useObjectActions } from "./useObjectActions";
import { useKeyframeActions } from "./useKeyframeActions";
import { useStepActions } from "./useStepActions";

export type { PendingDelete } from "./editorActionShared";

export function useEditorActions(
  id: string,
  room: SceneRoom,
  selection: EditorSelection,
  playback: TimelinePlaybackState,
) {
  const { scene, uiError, room: connection, editToken, origin } = room;
  const { selectedKeyframe } = selection;
  const pendingDelete = ref<PendingDelete | null>(null);

  function cancelDelete(): void {
    pendingDelete.value = null;
  }

  /** 只有首页能直接应用已校验的规划。协作场景即使断线也必须由服务端协调。 */
  async function commitStructure(candidate: Scene, op: StructureOp): Promise<void> {
    if (room.localMode) {
      const draft = connection.value;
      if (!draft || draft.provider) throw new Error("本地草稿不可用");
      syncScene(draft.doc, candidate);
      return;
    }
    await applyStructure(id, editToken.value, op);
  }

  function requireDoc(): { doc: NonNullable<SceneRoom["room"]["value"]>["doc"]; keyframeId: string } | null {
    const currentRoom = connection.value;
    const keyframe = selectedKeyframe.value;
    if (!currentRoom || !keyframe) return null;
    return { doc: currentRoom.doc, keyframeId: keyframe.id };
  }

  function setSceneTitle(raw: string): string {
    const value = raw.trim().slice(0, 80);
    const currentRoom = connection.value;
    if (currentRoom) writeSceneTitle(currentRoom.doc, value, { origin: origin.value });
    return value;
  }

  function onTitleChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = setSceneTitle(input.value);
  }

  function setArenaBackground(raw: string): string {
    const value = raw.trim().slice(0, 120);
    const currentRoom = connection.value;
    if (currentRoom) {
      updateArena(
        currentRoom.doc,
        { backgroundAssetId: value.length > 0 ? value : null },
        { origin: origin.value },
      );
      uiError.value = "";
    }
    return value;
  }

  function onArenaBackgroundChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    input.value = setArenaBackground(input.value);
  }

  function setArenaMetersPerUnit(raw: string): string | null {
    const current = scene.value;
    const currentRoom = connection.value;
    if (!current || !currentRoom) return null;
    const trimmed = raw.trim();
    if (trimmed === "") {
      updateArena(currentRoom.doc, { metersPerUnit: undefined }, { origin: origin.value });
      // updateArena 跳过 undefined，用 delete 语义直接清理字段。
      const root = currentRoom.doc.getMap<any>("scene");
      const arenaMap = root.get("arena");
      if (arenaMap && typeof arenaMap.delete === "function") {
        currentRoom.doc.transact(() => arenaMap.delete("metersPerUnit"), origin.value);
      }
      uiError.value = "";
      return "";
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) {
      uiError.value = "比例尺需要是大于 0 的数字";
      return current.arena.metersPerUnit === undefined ? "" : String(current.arena.metersPerUnit);
    }
    const rounded = Math.round(value * 1000) / 1000;
    updateArena(currentRoom.doc, { metersPerUnit: rounded }, { origin: origin.value });
    uiError.value = "";
    return String(rounded);
  }

  function onArenaMetersPerUnitChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const next = setArenaMetersPerUnit(input.value);
    if (next !== null) input.value = next;
  }

  const deps: EditorActionDeps = {
    room,
    selection,
    playback,
    pendingDelete,
    commitStructure,
    requireDoc,
  };

  const keyframeActions = useKeyframeActions(deps);
  const objectActions = useObjectActions(deps, keyframeActions.ensureEditableKeyframeForEdit);
  const stepActions = useStepActions(deps);

  async function confirmDelete(): Promise<void> {
    const pending = pendingDelete.value;
    if (!pending) return;
    pendingDelete.value = null;
    if (pending.kind === "object") await objectActions.performRemoveObject(pending.id);
    else if (pending.kind === "keyframe") {
      const keyframe = scene.value?.keyframes.find((item) => item.id === pending.id);
      if (!keyframe) {
        uiError.value = "这个关键帧已不存在";
        return;
      }
      await keyframeActions.performRemoveKeyframe(keyframe);
    } else await stepActions.performRemoveStep(pending.id);
  }

  const { performRemoveObject: _removeObj, ...publicObjectActions } = objectActions;
  const { performRemoveKeyframe: _removeKf, ...publicKeyframeActions } = keyframeActions;
  const { performRemoveStep: _removeStep, ...publicStepActions } = stepActions;

  return {
    pendingDelete,
    cancelDelete,
    confirmDelete,
    setSceneTitle,
    onTitleChange,
    setArenaBackground,
    onArenaBackgroundChange,
    setArenaMetersPerUnit,
    onArenaMetersPerUnitChange,
    ...publicObjectActions,
    ...publicKeyframeActions,
    ...publicStepActions,
  };
}

export type EditorActions = ReturnType<typeof useEditorActions>;
