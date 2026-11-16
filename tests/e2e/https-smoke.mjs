import assert from "node:assert/strict";
import { PROTOCOL_VERSION } from "../../packages/protocol/dist/index.js";

const base = new URL(process.env.HTTPS_URL ?? "https://localhost:8443");
assert.equal(base.protocol, "https:");

for (const path of ["/", "/main.js", "/protocol.js", "/connectivity.js", "/runtime-config.json"]) {
  const response = await fetch(new URL(path, base));
  assert.equal(response.status, 200, `${path} must load through trusted HTTPS`);
}

const wsUrl = new URL("/ws", base);
wsUrl.protocol = "wss:";
await new Promise((resolve, reject) => {
  const socket = new WebSocket(wsUrl);
  const timeout = setTimeout(() => {
    socket.close();
    reject(new Error("WSS heartbeat timed out"));
  }, 5_000);
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      messageId: "msg_https_smoke01",
      type: "signal.ping",
      payload: { nonce: "msg_https_nonce01" },
    }));
  });
  socket.addEventListener("error", () => {
    clearTimeout(timeout);
    socket.close();
    reject(new Error("WSS connection failed"));
  });
  socket.addEventListener("message", (event) => {
    clearTimeout(timeout);
    socket.close();
    try {
      const message = JSON.parse(String(event.data));
      assert.equal(message.type, "signal.pong");
      assert.equal(message.payload.nonce, "msg_https_nonce01");
      resolve();
    } catch (error) {
      reject(error);
    }
  }, { once: true });
});

console.log("HTTPS assets and WSS heartbeat passed with certificate verification enabled");
