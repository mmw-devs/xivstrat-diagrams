import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  SCENE_VERSION,
  renderSceneJsonSchema,
  renderSceneRulesMarkdown,
} from "@xivstrat/diagram-core";
import {
  RATE_LIMIT_POLICIES,
  describeRateLimitPolicy,
  rateLimitKeyLabel,
  type RateLimitScope,
} from "./rateLimit.ts";
import { BODY_LIMIT_LABEL } from "./limits.ts";

/** Agent 技能文档模板路径；Docker 运行时也需要一并复制该目录。 */
export const AGENT_SKILL_PATH = fileURLToPath(new URL("../skill/SKILL.template.md", import.meta.url));

export interface AgentEndpoint {
  readonly method: "GET" | "PUT";
  readonly path: string;
  readonly query?: string;
  readonly auth: boolean;
  readonly summary: string;
  /** 该接口从哪个令牌桶扣令牌；同一桶的接口共享额度。 */
  readonly rateLimit: RateLimitScope;
}

/**
 * Agent 接口的唯一元数据来源：接口路由路径、读取接口返回的 endpoints、
 * 技能文档里的接口表与 curl 示例都由这里生成。
 */
export const AGENT_ENDPOINTS = {
  skill: {
    method: "GET",
    path: "/api/agent/skill",
    auth: false,
    summary: "读取本技能文档",
    rateLimit: "skill",
  },
  read: {
    method: "GET",
    path: "/api/scenes/:sceneId/agent",
    auth: true,
    summary: "读取当前实时草稿、revision 与校验结果",
    rateLimit: "read",
  },
  write: {
    method: "PUT",
    path: "/api/scenes/:sceneId/agent",
    auth: true,
    summary: "带 baseRevision 写回完整场景，服务端按字段合并进实时文档",
    rateLimit: "write",
  },
  sample: {
    method: "GET",
    path: "/api/scenes/:sceneId/agent/sample",
    query: "atMs={毫秒}",
    auth: true,
    summary: "查看某个时刻每个对象的姿态",
    rateLimit: "read",
  },
  preview: {
    method: "GET",
    path: "/api/scenes/:sceneId/agent/preview.svg",
    query: "atMs={毫秒}",
    auth: true,
    summary: "渲染某个时刻的 SVG 预览",
    rateLimit: "read",
  },
} as const satisfies Record<string, AgentEndpoint>;

/** 把接口描述里的 :sceneId 与查询模板替换为实际场景 ID（保留 query 模板占位）。 */
export function agentEndpointUrl(endpoint: AgentEndpoint, sceneId: string): string {
  return endpoint.path.replace(":sceneId", sceneId) + (endpoint.query ? `?${endpoint.query}` : "");
}

export function agentEndpointsFor(sceneId: string): Record<"read" | "write" | "sample" | "preview", string> {
  return {
    read: agentEndpointUrl(AGENT_ENDPOINTS.read, sceneId),
    write: agentEndpointUrl(AGENT_ENDPOINTS.write, sceneId),
    sample: agentEndpointUrl(AGENT_ENDPOINTS.sample, sceneId),
    preview: agentEndpointUrl(AGENT_ENDPOINTS.preview, sceneId),
  };
}

/**
 * 场景内容的稳定摘要，用于 Agent 写入时的乐观并发检查。
 * 对象键按字典序递归规范化，数组顺序保留，因此同一份语义内容不会因键顺序不同而产生不同 revision。
 */
export function sceneRevision(scene: unknown): string {
  const digest = createHash("sha256").update(JSON.stringify(canonicalize(scene))).digest("hex");
  return `sha256:${digest}`;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalize(item));
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) sorted[key] = canonicalize(source[key]);
    return sorted;
  }
  return value;
}

function renderEndpointTable(): string {
  const rows = Object.values(AGENT_ENDPOINTS).map((endpoint) => {
    const query = "query" in endpoint && endpoint.query ? `?${endpoint.query}` : "";
    const auth = endpoint.auth ? "需要 `Authorization: Bearer <SCENE_TOKEN>`" : "不需要令牌";
    const limit = describeRateLimitPolicy(RATE_LIMIT_POLICIES[endpoint.rateLimit]);
    return `| ${endpoint.method} | \`${endpoint.path}${query}\` | ${endpoint.summary} | ${auth} | ${limit} |`;
  });
  return [
    "| 方法 | 路径 | 说明 | 鉴权 | 限流 |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

function renderRateLimitNotes(): string {
  const groups = new Map<RateLimitScope, string[]>();
  for (const endpoint of Object.values(AGENT_ENDPOINTS)) {
    const query = "query" in endpoint && endpoint.query ? `?${endpoint.query}` : "";
    const list = groups.get(endpoint.rateLimit) ?? [];
    list.push(`\`${endpoint.method} ${endpoint.path}${query}\``);
    groups.set(endpoint.rateLimit, list);
  }
  const lines = [...groups.entries()].map(([scope, endpoints]) => {
    const policy = RATE_LIMIT_POLICIES[scope];
    return `- ${policy.label}桶（${rateLimitKeyLabel(policy)}）：${endpoints.join("、")}共用同一个桶，${describeRateLimitPolicy(policy)}。`;
  });
  const structure = RATE_LIMIT_POLICIES.structure;
  lines.push(
    `- ${structure.label}桶（${rateLimitKeyLabel(structure)}）：\`POST /api/scenes/:sceneId/structure\`（编辑页结构性操作接口，不属于本技能的接口表）使用，${describeRateLimitPolicy(structure)}。`,
  );
  return lines.join("\n");
}

function shellEndpoint(endpoint: AgentEndpoint, query = ""): string {
  return `${endpoint.path.replace(":sceneId", "$SCENE_ID")}${query}`;
}

/**
 * 把技能模板中的占位符替换为由代码生成的内容：
 * 场景结构来自 Zod、语义规则来自 SCENE_RULES、接口来自 AGENT_ENDPOINTS。
 */
export function renderAgentSkill(template: string): string {
  const replacements: Record<string, string> = {
    SCENE_VERSION,
    SCENE_JSON_SCHEMA: renderSceneJsonSchema(),
    SCENE_RULES: renderSceneRulesMarkdown(),
    ENDPOINT_TABLE: renderEndpointTable(),
    RATE_LIMIT_NOTES: renderRateLimitNotes(),
    BODY_LIMIT: BODY_LIMIT_LABEL,
    ENDPOINT_READ: shellEndpoint(AGENT_ENDPOINTS.read),
    ENDPOINT_WRITE: shellEndpoint(AGENT_ENDPOINTS.write),
    ENDPOINT_SAMPLE: shellEndpoint(AGENT_ENDPOINTS.sample, "?atMs=1000"),
    ENDPOINT_PREVIEW: shellEndpoint(AGENT_ENDPOINTS.preview, "?atMs=1000"),
    ENDPOINT_SKILL: AGENT_ENDPOINTS.skill.path,
  };
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (placeholder, key: string) => {
    const value = replacements[key];
    if (value === undefined) throw new Error(`技能模板包含未知占位符：${placeholder}`);
    return value;
  });
}

let skillText: Promise<string> | null = null;

export function readAgentSkill(): Promise<string> {
  if (!skillText) {
    skillText = readFile(AGENT_SKILL_PATH, "utf8")
      .then(renderAgentSkill)
      .catch((error: unknown) => {
        skillText = null;
        throw error;
      });
  }
  return skillText;
}
