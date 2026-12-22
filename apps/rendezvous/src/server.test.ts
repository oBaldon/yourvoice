import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";

import {
  PROTOCOL_VERSION,
  type ServerMessage,
} from "@yourvoice/protocol";

import { createRendezvousServer } from "./server.js";

const server = createRendezvousServer({
  buildVersion: "test-build",
  reconnectGraceMs: 100,
  roomTtlMs: 60_000,
  maxPeersPerRoom: 2,
  rateLimitMessages: 100,
});

let baseUrl = "";
let wsUrl = "";

interface WsMessageEvent {
  readonly data: unknown;
}

interface WsClient {
  send(data: string): void;
  close(): void;
  addEventListener(
    type: "open" | "error",
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
  addEventListener(
    type: "message",
    listener: (event: WsMessageEvent) => void,
    options?: { readonly once?: boolean },
  ): void;
}

const WebSocketConstructor = (
  globalThis as unknown as {
    readonly WebSocket: new (url: string) => WsClient;
  }
).WebSocket;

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
      wsUrl = `ws://127.0.0.1:${port}/ws`;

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

function connect(): Promise<WsClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocketConstructor(wsUrl);

    socket.addEventListener(
      "open",
      () => resolve(socket),
      { once: true },
    );

    socket.addEventListener(
      "error",
      () => reject(new Error("WebSocket connection failed")),
      { once: true },
    );
  });
}

function nextMessage(socket: WsClient): Promise<ServerMessage> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("Timed out waiting for WebSocket message"));
    }, 2_000);

    socket.addEventListener(
      "message",
      (event) => {
        clearTimeout(timeout);
        resolve(JSON.parse(String(event.data)) as ServerMessage);
      },
      { once: true },
    );
  });
}

function send(
  socket: WsClient,
  messageId: string,
  type: string,
  payload: Record<string, unknown>,
): void {
  socket.send(
    JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      messageId,
      type,
      payload,
    }),
  );
}

test("GET /health returns healthy status", async () => {
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");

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

test("host creates room and guest joins", async () => {
  const host = await connect();
  const guest = await connect();

  send(host, "msg_create_001", "room.create", {});
  const created = await nextMessage(host);

  assert.equal(created.type, "room.created");

  if (created.type !== "room.created") {
    return;
  }

  const hostPeerId = created.payload.peerId;
  const hostSawJoin = nextMessage(host);

  send(
    guest,
    "msg_join_0001",
    "room.join",
    { roomId: created.payload.roomId },
  );

  const joined = await nextMessage(guest);
  const peerJoined = await hostSawJoin;

  assert.equal(joined.type, "room.joined");
  assert.equal(peerJoined.type, "peer.joined");

  if (joined.type === "room.joined") {
    assert.equal(joined.payload.roomId, created.payload.roomId);
    assert.equal(
      joined.payload.peers.some((peer) => peer.peerId === hostPeerId),
      true,
    );
  }

  host.close();
  guest.close();
});

test("duplicate messageId is rejected on the same connection", async () => {
  const socket = await connect();

  send(socket, "msg_duplicate_01", "room.create", {});
  const created = await nextMessage(socket);
  assert.equal(created.type, "room.created");

  send(socket, "msg_duplicate_01", "room.create", {});
  const duplicate = await nextMessage(socket);

  assert.equal(duplicate.type, "error");

  if (duplicate.type === "error") {
    assert.equal(duplicate.payload.code, "duplicate_message");
  }

  socket.close();
});

test("disconnected peer can resume during grace period", async () => {
  const firstSocket = await connect();

  send(firstSocket, "msg_create_resume", "room.create", {});
  const created = await nextMessage(firstSocket);

  assert.equal(created.type, "room.created");

  if (created.type !== "room.created") {
    return;
  }

  const session = created.payload;
  firstSocket.close();

  await new Promise((resolve) => setTimeout(resolve, 20));

  const resumedSocket = await connect();

  send(
    resumedSocket,
    "msg_resume_0001",
    "room.resume",
    {
      roomId: session.roomId,
      peerId: session.peerId,
      sessionToken: session.sessionToken,
    },
  );

  const resumed = await nextMessage(resumedSocket);

  assert.equal(resumed.type, "room.resumed");

  if (resumed.type === "room.resumed") {
    assert.equal(resumed.payload.peerId, session.peerId);
  }

  resumedSocket.close();
});

test("only host can close the room", async () => {
  const host = await connect();
  const guest = await connect();

  send(host, "msg_create_close", "room.create", {});
  const created = await nextMessage(host);

  assert.equal(created.type, "room.created");

  if (created.type !== "room.created") {
    return;
  }

  const hostJoinEvent = nextMessage(host);

  send(
    guest,
    "msg_join_close1",
    "room.join",
    { roomId: created.payload.roomId },
  );
  const joined = await nextMessage(guest);
  await hostJoinEvent;

  assert.equal(joined.type, "room.joined");

  send(
    guest,
    "msg_close_guest",
    "room.close",
    { roomId: created.payload.roomId },
  );
  const forbidden = await nextMessage(guest);

  assert.equal(forbidden.type, "error");

  if (forbidden.type === "error") {
    assert.equal(forbidden.payload.code, "forbidden");
  }

  const hostClosed = nextMessage(host);
  const guestClosed = nextMessage(guest);

  send(
    host,
    "msg_close_host1",
    "room.close",
    { roomId: created.payload.roomId },
  );

  assert.equal((await hostClosed).type, "room.closed");
  assert.equal((await guestClosed).type, "room.closed");
});


test("relays rtc.offer and ice candidates only to the target peer", async () => {
  const host = await connect();
  const guest = await connect();

  send(host, "msg_create_rtc1", "room.create", {});
  const created = await nextMessage(host);
  assert.equal(created.type, "room.created");
  if (created.type !== "room.created") return;

  const hostSawJoin = nextMessage(host);
  send(guest, "msg_join_rtc001", "room.join", { roomId: created.payload.roomId });
  const joined = await nextMessage(guest);
  await hostSawJoin;
  assert.equal(joined.type, "room.joined");
  if (joined.type !== "room.joined") return;

  send(host, "msg_offer_rtc01", "rtc.offer", {
    roomId: created.payload.roomId,
    targetPeerId: joined.payload.peerId,
    sdp: "v=0\r\ns=YourVoice\r\n",
  });

  const offer = await nextMessage(guest);
  assert.equal(offer.type, "rtc.offer");
  if (offer.type === "rtc.offer") {
    assert.equal(offer.payload.fromPeerId, created.payload.peerId);
    assert.equal(offer.payload.sdp, "v=0\r\ns=YourVoice\r\n");
  }

  send(guest, "msg_ice_rtc001", "ice.candidate", {
    roomId: created.payload.roomId,
    targetPeerId: created.payload.peerId,
    candidate: null,
  });

  const ice = await nextMessage(host);
  assert.equal(ice.type, "ice.candidate");
  if (ice.type === "ice.candidate") {
    assert.equal(ice.payload.fromPeerId, joined.payload.peerId);
    assert.equal(ice.payload.candidate, null);
  }

  host.close();
  guest.close();
});

test("rejects RTC signaling to a peer outside the room", async () => {
  const host = await connect();

  send(host, "msg_create_rtcb", "room.create", {});
  const created = await nextMessage(host);
  assert.equal(created.type, "room.created");
  if (created.type !== "room.created") return;

  send(host, "msg_offer_badpeer", "rtc.offer", {
    roomId: created.payload.roomId,
    targetPeerId: "abcdefghijklmnop",
    sdp: "v=0\r\n",
  });

  const error = await nextMessage(host);
  assert.equal(error.type, "error");
  if (error.type === "error") {
    assert.equal(error.payload.code, "peer_not_found");
  }

  host.close();
});


test("Milestone 1B rooms reject a third peer", async () => {
  const host = await connect();
  const guest = await connect();
  const third = await connect();

  send(host, "msg_create_two01", "room.create", {});
  const created = await nextMessage(host);
  assert.equal(created.type, "room.created");
  if (created.type !== "room.created") return;

  const hostSawJoin = nextMessage(host);
  send(guest, "msg_join_two001", "room.join", { roomId: created.payload.roomId });
  assert.equal((await nextMessage(guest)).type, "room.joined");
  await hostSawJoin;

  send(third, "msg_join_third1", "room.join", { roomId: created.payload.roomId });
  const rejected = await nextMessage(third);
  assert.equal(rejected.type, "error");
  if (rejected.type === "error") {
    assert.equal(rejected.payload.code, "room_full");
  }

  host.close();
  guest.close();
  third.close();
});

test("room full during reconnect grace explains that a previous participant may resume", async () => {
  const host = await connect();
  const guest = await connect();
  const replacement = await connect();

  send(host, "msg_create_grace", "room.create", {});
  const created = await nextMessage(host);
  assert.equal(created.type, "room.created");
  if (created.type !== "room.created") return;

  const hostSawJoin = nextMessage(host);
  send(guest, "msg_join_grace01", "room.join", { roomId: created.payload.roomId });
  assert.equal((await nextMessage(guest)).type, "room.joined");
  await hostSawJoin;

  guest.close();
  await new Promise((resolve) => setTimeout(resolve, 20));

  send(replacement, "msg_join_grace02", "room.join", { roomId: created.payload.roomId });
  const rejected = await nextMessage(replacement);

  assert.equal(rejected.type, "error");
  if (rejected.type === "error") {
    assert.equal(rejected.payload.code, "room_full");
    assert.match(rejected.payload.message, /reconnecting/i);
  }

  host.close();
  replacement.close();
});


test("expired guest cannot resume and the invite rejects a fresh guest", async () => {
  const host = await connect();
  const guest = await connect();
  const replacement = await connect();

  try {
    send(host, "msg_expiry_create", "room.create", {});
    const created = await nextMessage(host);
    assert.equal(created.type, "room.created");
    if (created.type !== "room.created") return;

    const hostSawJoin = nextMessage(host);
    send(guest, "msg_expiry_join01", "room.join", { roomId: created.payload.roomId });
    const joined = await nextMessage(guest);
    assert.equal(joined.type, "room.joined");
    if (joined.type !== "room.joined") return;
    await hostSawJoin;

    const hostSawDeparture = nextMessage(host);
    guest.close();
    const departure = await hostSawDeparture;
    assert.equal(departure.type, "peer.left");
    if (departure.type === "peer.left") {
      assert.equal(departure.payload.peerId, joined.payload.peerId);
      assert.equal(departure.payload.reason, "disconnect_timeout");
    }

    send(replacement, "msg_expiry_resume", "room.resume", {
      roomId: joined.payload.roomId,
      peerId: joined.payload.peerId,
      sessionToken: joined.payload.sessionToken,
    });
    const rejected = await nextMessage(replacement);
    assert.equal(rejected.type, "error");
    if (rejected.type === "error") assert.equal(rejected.payload.code, "resume_rejected");

    send(replacement, "msg_expiry_join02", "room.join", { roomId: created.payload.roomId });
    const newGuest = await nextMessage(replacement);
    assert.equal(newGuest.type, "error");
    if (newGuest.type === "error") assert.equal(newGuest.payload.code, "room_not_found");
  } finally {
    host.close();
    guest.close();
    replacement.close();
  }
});

test("remaining member resumes with sealed invite state", async () => {
  const host = await connect();
  const guest = await connect();
  const resumedSocket = await connect();
  try {
    send(host, "msg_sealed_create", "room.create", {});
    const created = await nextMessage(host);
    assert.equal(created.type, "room.created");
    if (created.type !== "room.created") return;
    const hostSawJoin = nextMessage(host);
    send(guest, "msg_sealed_join01", "room.join", { roomId: created.payload.roomId });
    assert.equal((await nextMessage(guest)).type, "room.joined");
    await hostSawJoin;
    const hostSawDeparture = nextMessage(host);
    guest.close();
    const departure = await hostSawDeparture;
    assert.equal(departure.type, "peer.left");
    if (departure.type === "peer.left") assert.equal(departure.payload.reason, "disconnect_timeout");
    host.close();
    await new Promise((resolve) => setTimeout(resolve, 10));
    send(resumedSocket, "msg_sealed_resume", "room.resume", {
      roomId: created.payload.roomId,
      peerId: created.payload.peerId,
      sessionToken: created.payload.sessionToken,
    });
    const response = await nextMessage(resumedSocket);
    assert.equal(response.type, "room.resumed");
    if (response.type === "room.resumed") assert.equal(response.payload.acceptingJoins, false);
  } finally {
    host.close();
    guest.close();
    resumedSocket.close();
  }
});

test("signal.ping receives signal.pong without room membership", async () => {
  const socket = await connect();

  send(socket, "msg_ping_server1", "signal.ping", {
    nonce: "hb_server_0001",
  });

  const pong = await nextMessage(socket);
  assert.equal(pong.type, "signal.pong");

  if (pong.type === "signal.pong") {
    assert.equal(pong.payload.nonce, "hb_server_0001");
  }

  socket.close();
});
