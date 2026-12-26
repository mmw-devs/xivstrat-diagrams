import { validateScene, type Scene } from "@xivstrat/diagram-core";
import { createSceneDoc } from "@xivstrat/diagram-editor";
import { createStarterScene } from "./starter";

const draftKey = "xivstrat:local-draft";

function readLocalDraft(): Scene | null {
  try {
    const text = window.sessionStorage.getItem(draftKey);
    if (!text) return null;
    const result = validateScene(JSON.parse(text));
    return result.ok ? result.scene : null;
  } catch {
    // 浏览器禁用存储或旧数据损坏时，仍然允许用示例开始编辑。
    return null;
  }
}

export function createLocalDraft() {
  const doc = createSceneDoc(readLocalDraft() ?? createStarterScene());
  return { doc, provider: null, destroy: () => doc.destroy() };
}

/** 只暂存通过校验的场景，不保存令牌、在线状态或撤销记录。 */
export function storeLocalDraft(scene: Scene): boolean {
  try {
    window.sessionStorage.setItem(draftKey, JSON.stringify(scene));
    return true;
  } catch {
    return false;
  }
}
