import assert from "node:assert/strict";
import test from "node:test";
import type { MemberInfo } from "../src/realtime.ts";
import {
  formatCollaboratorNames,
  groupCollaboratorsByKeyframe,
} from "../src/timelinePresence.ts";

function makeMember(partial: Partial<MemberInfo> & Pick<MemberInfo, "clientId" | "name">): MemberInfo {
  return {
    color: "#1f6feb",
    role: "editor",
    keyframeId: "",
    selectedObjectIds: [],
    cursor: null,
    ...partial,
  };
}

test("groupCollaboratorsByKeyframe 仅按关键帧分组其他编辑者并保持顺序", () => {
  const members: MemberInfo[] = [
    makeMember({ clientId: 1, name: "我自己", keyframeId: "k0" }),
    makeMember({ clientId: 2, name: "MT", keyframeId: "k0" }),
    makeMember({ clientId: 3, name: "观众", role: "viewer", keyframeId: "k0" }),
    makeMember({ clientId: 4, name: "ST", keyframeId: "k1" }),
    makeMember({ clientId: 5, name: "未定位", keyframeId: "" }),
    makeMember({ clientId: 6, name: "H1", keyframeId: "k0" }),
  ];

  const grouped = groupCollaboratorsByKeyframe(members, 1);
  assert.deepEqual([...grouped.keys()], ["k0", "k1"]);
  assert.deepEqual(
    grouped.get("k0")?.map((member) => member.name),
    ["MT", "H1"],
  );
  assert.deepEqual(
    grouped.get("k1")?.map((member) => member.name),
    ["ST"],
  );
});

test("formatCollaboratorNames 使用顿号连接成员昵称", () => {
  const members: MemberInfo[] = [
    makeMember({ clientId: 2, name: "MT" }),
    makeMember({ clientId: 6, name: "H1" }),
    makeMember({ clientId: 7, name: "D1" }),
  ];
  assert.equal(formatCollaboratorNames(members), "MT、H1、D1");
  assert.equal(formatCollaboratorNames([]), "");
});
