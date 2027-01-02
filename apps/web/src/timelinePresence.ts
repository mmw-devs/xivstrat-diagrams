import type { MemberInfo } from "./realtime.ts";

/** 按关键帧 ID 分组远端编辑者，保持原有成员顺序；排除自己、观看者和未停在关键帧的成员。 */
export function groupCollaboratorsByKeyframe(
  members: readonly MemberInfo[],
  selfClientId: number,
): Map<string, MemberInfo[]> {
  const grouped = new Map<string, MemberInfo[]>();
  for (const member of members) {
    if (member.clientId === selfClientId) continue;
    if (member.role !== "editor") continue;
    if (!member.keyframeId) continue;
    const bucket = grouped.get(member.keyframeId);
    if (bucket) bucket.push(member);
    else grouped.set(member.keyframeId, [member]);
  }
  return grouped;
}

export function formatCollaboratorNames(members: readonly MemberInfo[]): string {
  return members.map((member) => member.name).join("、");
}
