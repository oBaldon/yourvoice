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

test("development CSP does not emit the invalid IPv6 WebSocket source", async () => {
  const serve = await readFile(new URL("./serve.mjs", import.meta.url), "utf8");

  assert.equal(serve.includes("ws://[::1]:8080"), false);
  assert.match(serve, /connect-src 'self' ws:\/\/localhost:8080 ws:\/\/127\.0\.0\.1:8080;/);
});
