import { ref } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import { setSceneTitle as writeSceneTitle, syncScene } from "@xivstrat/diagram-editor";
import { applyStructure, type StructureOp } from "../api";
import type { SceneRoom } from "./useSceneRoom";
import type { EditorSelection } from "./useEditorSelection";
import type { EditorActionDeps, PendingDelete } from "./editorActionShared";
import { useObjectActions } from "./useObjectActions";
import { useKeyframeActions } from "./useKeyframeActions";
import { useStepActions } from "./useStepActions";

export type { PendingDelete } from "./editorActionShared";

export function useEditorActions(id: string, room: SceneRoom, selection: EditorSelection) {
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

  const deps: EditorActionDeps = {
    room,
    selection,
    pendingDelete,
    commitStructure,
    requireDoc,
  };

  const objectActions = useObjectActions(deps);
  const keyframeActions = useKeyframeActions(deps);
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
    ...publicObjectActions,
    ...publicKeyframeActions,
    ...publicStepActions,
  };
}

export type EditorActions = ReturnType<typeof useEditorActions>;
