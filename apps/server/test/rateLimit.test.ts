import test from "node:test";
import assert from "node:assert/strict";
import {
  RATE_LIMIT_POLICIES,
  RateLimiter,
  describeRateLimitPolicy,
} from "../src/rateLimit.ts";

test("令牌桶突发耗尽后按速率补充，Retry-After 向上取整", () => {
  let now = 1_000_000;
  const limiter = new RateLimiter({}, () => now);
  const write = RATE_LIMIT_POLICIES.write;
  for (let index = 0; index < write.capacity; index++) {
    assert.deepEqual(limiter.consume("write", "scene-a"), { allowed: true });
  }
  assert.deepEqual(limiter.consume("write", "scene-a"), {
    allowed: false,
    retryAfterSeconds: 1,
  });

  now += 400;
  assert.deepEqual(limiter.consume("write", "scene-a"), {
    allowed: false,
    retryAfterSeconds: 1,
  });
  now += 600;
  assert.deepEqual(limiter.consume("write", "scene-a"), { allowed: true });
  assert.equal(limiter.consume("write", "scene-a").allowed, false);
});

test("令牌桶不会超过容量，部分补充的等待时间按剩余量计算", () => {
  let now = 1_000_000;
  const limiter = new RateLimiter({ read: { capacity: 2, refillPerSecond: 10 } }, () => now);
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  const denied = limiter.consume("read", "scene-a");
  assert.equal(denied.allowed, false);
  if (!denied.allowed) assert.equal(denied.retryAfterSeconds, 1);

  // 100 毫秒补 1 个令牌；再等很久也不会超过容量 2。
  now += 100;
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  now += 10_000;
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  assert.equal(limiter.consume("read", "scene-a").allowed, false);
});

test("不同范围与不同场景的桶相互隔离", () => {
  let now = 1_000_000;
  const limiter = new RateLimiter({ write: { capacity: 1, refillPerSecond: 1 } }, () => now);
  assert.equal(limiter.consume("write", "scene-a").allowed, true);
  assert.equal(limiter.consume("write", "scene-a").allowed, false);
  assert.equal(limiter.consume("write", "scene-b").allowed, true);
  assert.equal(limiter.consume("structure", "scene-a").allowed, true);
  assert.equal(limiter.consume("read", "scene-a").allowed, true);
  assert.equal(limiter.consume("skill", "127.0.0.1").allowed, true);
  assert.equal(limiter.consume("skill", "127.0.0.2").allowed, true);
});

test("限流覆盖值必须是合法数字", () => {
  assert.throws(() => new RateLimiter({ write: { capacity: 0 } }), RangeError);
  assert.throws(() => new RateLimiter({ write: { capacity: Number.NaN } }), RangeError);
  assert.throws(() => new RateLimiter({ write: { refillPerSecond: 0 } }), RangeError);
  assert.throws(() => new RateLimiter({ write: { refillPerSecond: Number.POSITIVE_INFINITY } }), RangeError);
});

test("限流说明包含策略的维度、容量与补充速率", () => {
  const text = describeRateLimitPolicy(RATE_LIMIT_POLICIES.structure);
  assert.match(text, /^按场景/);
  assert.ok(text.includes(`初始可突发 ${RATE_LIMIT_POLICIES.structure.capacity} 次`));
  assert.ok(text.includes(`每秒补充 ${RATE_LIMIT_POLICIES.structure.refillPerSecond} 次`));
});
