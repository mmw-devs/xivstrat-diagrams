import type { MemberInfo } from "../realtime";

/** Lite 模式不包含协作者状态，返回空映射，避免引入 timelinePresence.ts 与 realtime.ts。 */
export function groupCollaboratorsByKeyframe(
  _members: readonly MemberInfo[],
  _selfClientId: number,
): Map<string, MemberInfo[]> {
  return new Map();
}

export function formatCollaboratorNames(_members: readonly MemberInfo[]): string {
  return "";
}
