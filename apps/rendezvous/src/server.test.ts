import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";

import { PROTOCOL_VERSION } from "@yourvoice/protocol";

import { createRendezvousServer } from "./server.js";

const server = createRendezvousServer({
  buildVersion: "test-build",
});

let baseUrl = "";

before(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);

    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);

      const address = server.address();

      assert.ok(address !== null);
      assert.equal(typeof address, "object");

      const port = (address as AddressInfo).port;

      baseUrl = `http://127.0.0.1:${port}`;

      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }

      resolve();
    });
  });
});

test("GET /health returns healthy status", async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("cache-control"),
    "no-store",
  );

  assert.deepEqual(await response.json(), {
    status: "ok",
  });
});

test("GET /version returns protocol and build versions", async () => {
  const response = await fetch(`${baseUrl}/version`);

  assert.equal(response.status, 200);

  assert.deepEqual(await response.json(), {
    service: "rendezvous",
    protocolVersion: PROTOCOL_VERSION,
    buildVersion: "test-build",
  });
});

test("unknown route returns 404", async () => {
  const response = await fetch(`${baseUrl}/unknown`);

  assert.equal(response.status, 404);

  assert.deepEqual(await response.json(), {
    error: "not_found",
  });
});

test("unsupported method returns 405", async () => {
  const response = await fetch(`${baseUrl}/health`, {
    method: "POST",
  });

  assert.equal(response.status, 405);

  assert.deepEqual(await response.json(), {
    error: "method_not_allowed",
  });
});