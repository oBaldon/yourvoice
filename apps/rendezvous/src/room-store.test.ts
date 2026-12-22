import assert from "node:assert/strict";
import { test } from "node:test";

import { RoomStore } from "./room-store.js";

test("room expires after its TTL", () => {
  let now = 1_000;
  const store = new RoomStore({
    roomTtlMs: 10_000,
    maxRooms: 10,
    maxPeersPerRoom: 8,
    now: () => now,
  });

  const created = store.createRoom();
  assert.notEqual(created, null);

  const roomId = created?.room.roomId ?? "";
  assert.notEqual(store.getRoom(roomId), undefined);

  now += 10_001;

  assert.equal(store.getRoom(roomId), undefined);
  assert.equal(store.size, 0);
});

test("room enforces participant limit", () => {
  const store = new RoomStore({
    roomTtlMs: 10_000,
    maxRooms: 10,
    maxPeersPerRoom: 2,
  });

  const created = store.createRoom();
  assert.notEqual(created, null);

  const roomId = created?.room.roomId ?? "";
  const firstJoin = store.joinRoom(roomId);
  const secondJoin = store.joinRoom(roomId);

  assert.equal(firstJoin.ok, true);
  assert.deepEqual(secondJoin, {
    ok: false,
    reason: "room_full",
  });
});

test("resume requires the exact session token", () => {
  const store = new RoomStore({
    roomTtlMs: 10_000,
    maxRooms: 10,
    maxPeersPerRoom: 8,
  });

  const created = store.createRoom();
  assert.notEqual(created, null);

  if (created === null) {
    return;
  }

  const { room, peer } = created;

  store.markDisconnected(room.roomId, peer.peerId);

  assert.deepEqual(
    store.resumePeer(room.roomId, peer.peerId, "A".repeat(43)),
    {
      ok: false,
      reason: "resume_rejected",
    },
  );

  const resumed = store.resumePeer(
    room.roomId,
    peer.peerId,
    peer.sessionToken,
  );

  assert.equal(resumed.ok, true);

  if (resumed.ok) {
    assert.equal(resumed.peer.connected, true);
    assert.equal(resumed.peer.disconnectedAt, null);
  }
});

test("sealed room rejects joins while existing members may resume", () => {
  const store = new RoomStore({ roomTtlMs: 10_000, maxRooms: 10, maxPeersPerRoom: 2 });
  const created = store.createRoom();
  assert.ok(created);
  const guest = store.joinRoom(created.room.roomId);
  assert.ok(guest.ok);
  store.markDisconnected(created.room.roomId, guest.peer.peerId);
  created.room.acceptingJoins = false;
  assert.deepEqual(store.joinRoom(created.room.roomId), { ok: false, reason: "room_not_found" });
  assert.equal(store.resumePeer(created.room.roomId, guest.peer.peerId, guest.peer.sessionToken).ok, true);
});
