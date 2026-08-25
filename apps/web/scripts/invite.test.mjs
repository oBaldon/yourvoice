import assert from "node:assert/strict";
import test from "node:test";

import { parseRoomReference } from "../dist/invite.js";

const roomId = "abcdefghijklmnopqrstuvwx";
const baseUrl = "http://localhost:5173/";

test("accepts a raw room ID", () => {
  assert.equal(parseRoomReference(`  ${roomId}  `, baseUrl), roomId);
});

test("extracts a room ID from an invite URL", () => {
  assert.equal(
    parseRoomReference(`${baseUrl}?room=${roomId}`, baseUrl),
    roomId,
  );
});

test("rejects invalid and ambiguous room references", () => {
  assert.equal(parseRoomReference("short", baseUrl), null);
  assert.equal(parseRoomReference(`${baseUrl}?room=short`, baseUrl), null);
  assert.equal(parseRoomReference("", `${baseUrl}?room=${roomId}`), null);
  assert.equal(
    parseRoomReference(`${baseUrl}?room=${roomId}&room=${"z".repeat(24)}`, baseUrl),
    null,
  );
});
