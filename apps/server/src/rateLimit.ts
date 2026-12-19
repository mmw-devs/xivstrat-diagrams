/**
 * Agent 接口与结构性操作接口的令牌桶限流策略。
 *
 * 这里是限流数值的唯一来源：技能文档接口表里的限流列、README 与架构文档中的说明
 * 都应与这里保持一致。每个桶独立计数，初始为满，按每秒补充的速率恢复。
 */
export interface RateLimitPolicy {
  /** 技能文档里展示的桶名称。 */
  readonly label: string;
  /** 桶按什么维度隔离：来源连接地址（IP）或场景 ID。 */
  readonly key: "ip" | "scene";
  /** 桶容量，即空闲后一次可突发的最多请求数。 */
  readonly capacity: number;
  /** 每秒补充的令牌数。 */
  readonly refillPerSecond: number;
}

export const RATE_LIMIT_POLICIES = {
  skill: { label: "技能文档", key: "ip", capacity: 10, refillPerSecond: 1 },
  read: { label: "读取", key: "scene", capacity: 30, refillPerSecond: 10 },
  write: { label: "写入", key: "scene", capacity: 5, refillPerSecond: 1 },
  structure: { label: "结构性操作", key: "scene", capacity: 20, refillPerSecond: 5 },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitScope = keyof typeof RATE_LIMIT_POLICIES;
export type RateLimitOverrides = Partial<
  Record<RateLimitScope, Partial<Pick<RateLimitPolicy, "capacity" | "refillPerSecond">>>
>;

export interface RateLimitAllowed {
  readonly allowed: true;
}

export interface RateLimitDenied {
  readonly allowed: false;
  readonly retryAfterSeconds: number;
}

export type RateLimitResult = RateLimitAllowed | RateLimitDenied;

export function rateLimitKeyLabel(policy: RateLimitPolicy): string {
  return policy.key === "ip" ? "按来源 IP" : "按场景";
}

export function rateLimitRuleLabel(policy: RateLimitPolicy): string {
  return `初始可突发 ${policy.capacity} 次，之后每秒补充 ${policy.refillPerSecond} 次`;
}

export function describeRateLimitPolicy(policy: RateLimitPolicy): string {
  return `${rateLimitKeyLabel(policy)}，${rateLimitRuleLabel(policy)}`;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

const PRUNE_THRESHOLD = 1000;

/**
 * 进程内令牌桶。桶键是「范围:维度值」，因此不同范围的桶互不影响；
 * 时钟可注入，便于测试补充令牌与 Retry-After 的计算。
 */
export class RateLimiter {
  private readonly policies: Record<RateLimitScope, RateLimitPolicy>;
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    overrides: RateLimitOverrides = {},
    private readonly now: () => number = Date.now,
  ) {
    const policies = {} as Record<RateLimitScope, RateLimitPolicy>;
    for (const scope of Object.keys(RATE_LIMIT_POLICIES) as RateLimitScope[]) {
      const base = RATE_LIMIT_POLICIES[scope];
      const override = overrides[scope];
      const capacity = override?.capacity ?? base.capacity;
      const refillPerSecond = override?.refillPerSecond ?? base.refillPerSecond;
      if (!Number.isFinite(capacity) || capacity < 1) {
        throw new RangeError(`限流范围 ${scope} 的 capacity 必须是大于等于 1 的有限数字`);
      }
      if (!Number.isFinite(refillPerSecond) || refillPerSecond <= 0) {
        throw new RangeError(`限流范围 ${scope} 的 refillPerSecond 必须是大于 0 的有限数字`);
      }
      policies[scope] = { ...base, capacity, refillPerSecond };
    }
    this.policies = policies;
  }

  consume(scope: RateLimitScope, key: string): RateLimitResult {
    const policy = this.policies[scope];
    const now = this.now();
    if (this.buckets.size >= PRUNE_THRESHOLD) this.prune(now);
    const bucketKey = `${scope}:${key}`;
    let bucket = this.buckets.get(bucketKey);
    if (!bucket) {
      bucket = { tokens: policy.capacity, updatedAt: now };
      this.buckets.set(bucketKey, bucket);
    } else {
      const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1000;
      bucket.tokens = Math.min(policy.capacity, bucket.tokens + elapsedSeconds * policy.refillPerSecond);
      bucket.updatedAt = Math.max(bucket.updatedAt, now);
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true };
    }
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((1 - bucket.tokens) / policy.refillPerSecond),
    );
    return { allowed: false, retryAfterSeconds };
  }

  /** 桶数量过多时清理已经补满的桶，避免已删除场景的桶长期占用内存。 */
  private prune(now: number): void {
    for (const [bucketKey, bucket] of this.buckets) {
      const separator = bucketKey.indexOf(":");
      if (separator === -1) continue;
      const scope = bucketKey.slice(0, separator) as RateLimitScope;
      const policy = this.policies[scope];
      if (!policy) continue;
      const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1000;
      const tokens = Math.min(
        policy.capacity,
        bucket.tokens + elapsedSeconds * policy.refillPerSecond,
      );
      if (tokens >= policy.capacity) this.buckets.delete(bucketKey);
    }
  }
}
