import type { Ref } from "vue";
import type { Scene } from "@xivstrat/diagram-core";
import type { StructureOp } from "../api";
import type { SceneRoom } from "./useSceneRoom";
import type { EditorSelection } from "./useEditorSelection";
import type { TimelinePlaybackState } from "./useTimelinePlayback";

export type PendingDelete =
  | { kind: "keyframe"; id: string; label: string }
  | { kind: "object"; id: string; label: string }
  | { kind: "step"; id: string; label: string };

export interface EditorActionDeps {
  room: SceneRoom;
  selection: EditorSelection;
  playback: TimelinePlaybackState;
  pendingDelete: Ref<PendingDelete | null>;
  commitStructure: (candidate: Scene, op: StructureOp) => Promise<void>;
  requireDoc: () => { doc: NonNullable<SceneRoom["room"]["value"]>["doc"]; keyframeId: string } | null;
}
