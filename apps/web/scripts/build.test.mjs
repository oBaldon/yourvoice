import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const mainUrl = new URL("../dist/main.js", import.meta.url);
const protocolUrl = new URL("../dist/protocol.js", import.meta.url);
const connectivityUrl = new URL("../dist/connectivity.js", import.meta.url);

test("browser build resolves YourVoice workspace imports", async () => {
  const main = await readFile(mainUrl, "utf8");

  assert.doesNotMatch(main, /@yourvoice\/protocol/);
  assert.doesNotMatch(main, /@yourvoice\/connectivity/);
  assert.match(main, /from ["']\.\/protocol\.js["']/);
  assert.match(main, /from ["']\.\/connectivity\.js["']/);
  await access(protocolUrl);
  await access(connectivityUrl);
});

test("development CSP allows local WebSocket connections without an invalid IPv6 literal source", async () => {
  const serve = await readFile(new URL("./serve.mjs", import.meta.url), "utf8");

  assert.equal(serve.includes("ws://[::1]:8080"), false);
  assert.match(serve, /connect-src 'self' ws: wss:;/);
});


test("browser build includes signaling heartbeat and reconnect diagnostics", async () => {
  const main = await readFile(mainUrl, "utf8");

  assert.match(main, /signal\.ping/);
  assert.match(main, /Signaling reconnects:/);
  assert.match(main, /Last signaling interruption:/);
  assert.match(main, /heartbeat_timeout/);
});


test("browser reconnect stays persistent and distinguishes expired signaling sessions", async () => {
  const main = await readFile(mainUrl, "utf8");

  assert.match(main, /Signaling unavailable; retrying/);
  assert.match(main, /session_expired/);
  assert.match(main, /resume_rejected/);
  assert.doesNotMatch(main, /reconnectAttempt >= 6\)[\s\S]{0,200}return;/);
});
