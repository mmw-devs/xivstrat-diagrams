import type { SceneRoom } from "../composables/useSceneRoom.ts";
import { useLiteSession } from "./useLiteSession.ts";

/** 签名与 useSceneRoom(id: string) 严格一致，避免把 id 误传为 hostOverride。 */
export function createEditorSession(_id: string): SceneRoom {
  return useLiteSession();
}
