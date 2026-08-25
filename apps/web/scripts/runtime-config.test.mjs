import assert from "node:assert/strict";
import { test } from "node:test";

import { parseStunUrls } from "./runtime-config.mjs";

test("empty STUN config keeps direct host-candidate mode", () => {
  assert.deepEqual(parseStunUrls(undefined), []);
  assert.deepEqual(parseStunUrls(""), []);
});

test("parses and deduplicates explicit STUN endpoints", () => {
  assert.deepEqual(
    parseStunUrls("stun:stun.example.test:3478, stun:stun.example.test:3478,stun:[2001:db8::1]:3478"),
    ["stun:stun.example.test:3478", "stun:[2001:db8::1]:3478"],
  );
});

test("rejects TURN, credentials and excessive STUN configuration", () => {
  assert.throws(() => parseStunUrls("turn:relay.example.test:3478"));
  assert.throws(() => parseStunUrls("stun:user@example.test:3478"));
  assert.throws(() => parseStunUrls("stun:a,stun:b,stun:c,stun:d,stun:e"));
});
