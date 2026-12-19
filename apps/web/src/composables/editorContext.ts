import { inject, type InjectionKey } from "vue";
import type { EditorContext } from "./useEditor";

export const editorKey: InjectionKey<EditorContext> = Symbol("editor");

export function useEditorContext(): EditorContext {
  const editor = inject(editorKey);
  if (!editor) throw new Error("编辑器组件必须在 EditorView 内使用");
  return editor;
}
