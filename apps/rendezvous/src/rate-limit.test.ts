import assert from "node:assert/strict";
import { test } from "node:test";

import { SlidingWindowRateLimiter } from "./rate-limit.js";

test("sliding window limiter allows capacity and then rejects", () => {
  let now = 1_000;
  const limiter = new SlidingWindowRateLimiter(2, 1_000, () => now);

  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), true);
  assert.equal(limiter.allow(), false);

  now += 1_001;

  assert.equal(limiter.allow(), true);
});
