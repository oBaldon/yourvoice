import assert from "node:assert/strict";
import { test } from "node:test";

import { PROTOCOL_VERSION, parseClientMessage } from "./index.js";

const roomId = "abcdefghijklmnopqrstuvwx";
const peerId = "abcdefghijklmnop";

test("accepts a valid room.create envelope", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_create_001",
    type: "room.create",
    payload: {},
  }).ok, true);
});

test("accepts rtc.offer and ice end-of-candidates", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_offer_0001",
    type: "rtc.offer",
    payload: { roomId, targetPeerId: peerId, sdp: "v=0\r\n" },
  }).ok, true);

  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_ice_end01",
    type: "ice.candidate",
    payload: { roomId, targetPeerId: peerId, candidate: null },
  }).ok, true);
});

test("rejects oversized SDP and malformed ICE candidates", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_offer_bad1",
    type: "rtc.offer",
    payload: { roomId, targetPeerId: peerId, sdp: "x".repeat(12_001) },
  }).ok, false);

  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_ice_bad001",
    type: "ice.candidate",
    payload: { roomId, targetPeerId: peerId, candidate: { candidate: 42 } },
  }).ok, false);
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

test("rejects 0.3.1 clients under the sealed-room policy", () => {
  const result = parseClientMessage({
    protocolVersion: "0.3.1",
    messageId: "msg_old_version01",
    type: "room.create",
    payload: {},
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, "unsupported_protocol");
});

test("rejects unknown payload fields", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_create_001",
    type: "room.create",
    payload: { unexpected: true },
  }).ok, false);
});

test("rejects malformed room identifiers", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_join_001",
    type: "room.join",
    payload: { roomId: "short" },
  }).ok, false);
});


test("accepts signaling heartbeat and rejects malformed heartbeat nonce", () => {
  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_ping_0001",
    type: "signal.ping",
    payload: { nonce: "hb_nonce_0001" },
  }).ok, true);

  assert.equal(parseClientMessage({
    protocolVersion: PROTOCOL_VERSION,
    messageId: "msg_ping_0002",
    type: "signal.ping",
    payload: { nonce: "x" },
  }).ok, false);
});
