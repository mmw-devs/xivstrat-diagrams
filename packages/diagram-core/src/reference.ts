import { z } from "zod";
import { sceneSchema } from "./schema.ts";

/**
 * 由 Zod Schema 直接生成场景 JSON Schema（draft 2020-12）。
 * 技能文档中的结构说明只使用这份输出，不手写字段与范围。
 */
export function sceneJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(sceneSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
}

export function renderSceneJsonSchema(): string {
  return JSON.stringify(sceneJsonSchema(), null, 2);
}
