import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PROTOCOL_VERSION,
  parseClientMessage,
} from "./index.js";

test("accepts a valid room.create envelope", () => {
  const result = parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_create_001",
    type: "room.create",
    payload: {},
  });

  assert.equal(result.ok, true);
});

test("rejects unsupported protocol versions", () => {
  const result = parseClientMessage({
    protocolVersion: "99.0.0",
    messageId: "msg_create_001",
    type: "room.create",
    payload: {},
  });

  assert.deepEqual(result, {
    ok: false,
    code: "unsupported_protocol",
    message: `Expected protocolVersion ${PROTOCOL_VERSION}`,
  });
});

test("rejects unknown payload fields", () => {
  const result = parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_create_001",
    type: "room.create",
    payload: { unexpected: true },
  });

  assert.equal(result.ok, false);
});

test("rejects malformed room identifiers", () => {
  const result = parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_join_001",
    type: "room.join",
    payload: { roomId: "short" },
  });

  assert.equal(result.ok, false);
});
