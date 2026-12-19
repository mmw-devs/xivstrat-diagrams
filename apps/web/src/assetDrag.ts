/** 素材面板拖拽到画布时使用的 dataTransfer 类型，跟普通文本拖拽区分开。 */
export const ASSET_MIME = "application/x-xivstrat-asset";

export interface AssetDragPayload {
  kind: string;
}
