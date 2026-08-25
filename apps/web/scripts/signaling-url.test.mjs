import assert from "node:assert/strict";
import test from "node:test";

import { buildSignalingUrl } from "../dist/signaling-url.js";

test("builds signaling URLs for localhost, IPv4 and IPv6 literals", () => {
  assert.equal(buildSignalingUrl("http://localhost:5173/"), "ws://localhost:8080/ws");
  assert.equal(buildSignalingUrl("http://127.0.0.1:5173/?room=test"), "ws://127.0.0.1:8080/ws");
  assert.equal(buildSignalingUrl("http://[::1]:5173/"), "ws://[::1]:8080/ws");
  assert.equal(buildSignalingUrl("https://voice.example.test/"), "wss://voice.example.test:8080/ws");
});
