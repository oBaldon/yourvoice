import { randomBytes, timingSafeEqual } from "node:crypto";

export interface PeerRecord {
  readonly peerId: string;
  readonly sessionToken: string;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RoomRecord {
  readonly roomId: string;
  readonly hostPeerId: string;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly peers: Map<string, PeerRecord>;
  acceptingJoins: boolean;
}

export type JoinResult =
  | { readonly ok: true; readonly room: RoomRecord; readonly peer: PeerRecord }
  | { readonly ok: false; readonly reason: "room_not_found" | "room_full" };

export type ResumeResult =
  | { readonly ok: true; readonly room: RoomRecord; readonly peer: PeerRecord }
  | { readonly ok: false; readonly reason: "room_not_found" | "resume_rejected" };

export interface RoomStoreOptions {
  readonly roomTtlMs: number;
  readonly maxRooms: number;
  readonly maxPeersPerRoom: number;
  readonly now?: () => number;
}

function randomId(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

function secureTokenEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);

  return a.length === b.length && timingSafeEqual(a, b);
}

export class RoomStore {
  readonly #rooms = new Map<string, RoomRecord>();
  readonly #roomTtlMs: number;
  readonly #maxRooms: number;
  readonly #maxPeersPerRoom: number;
  readonly #now: () => number;

  constructor(options: RoomStoreOptions) {
    this.#roomTtlMs = options.roomTtlMs;
    this.#maxRooms = options.maxRooms;
    this.#maxPeersPerRoom = options.maxPeersPerRoom;
    this.#now = options.now ?? Date.now;
  }

  get size(): number {
    return this.#rooms.size;
  }

  createRoom(): { readonly room: RoomRecord; readonly peer: PeerRecord } | null {
    this.expireRooms();

    if (this.#rooms.size >= this.#maxRooms) {
      return null;
    }

    const now = this.#now();
    const host = this.#createPeer();
    const room: RoomRecord = {
      roomId: randomId(18),
      hostPeerId: host.peerId,
      createdAt: now,
      expiresAt: now + this.#roomTtlMs,
      peers: new Map([[host.peerId, host]]),
      acceptingJoins: true,
    };

    this.#rooms.set(room.roomId, room);
    return { room, peer: host };
  }

  joinRoom(roomId: string): JoinResult {
    const room = this.getRoom(roomId);

    if (room === undefined || !room.acceptingJoins) {
      return { ok: false, reason: "room_not_found" };
    }

    if (room.peers.size >= this.#maxPeersPerRoom) {
      return { ok: false, reason: "room_full" };
    }

    const peer = this.#createPeer();
    room.peers.set(peer.peerId, peer);

    return { ok: true, room, peer };
  }

  hasDisconnectedPeer(roomId: string): boolean {
    const room = this.getRoom(roomId);
    if (room === undefined) return false;
    return [...room.peers.values()].some((peer) => !peer.connected);
  }

  resumePeer(
    roomId: string,
    peerId: string,
    sessionToken: string,
  ): ResumeResult {
    const room = this.getRoom(roomId);

    if (room === undefined) {
      return { ok: false, reason: "room_not_found" };
    }

    const peer = room.peers.get(peerId);

    if (
      peer === undefined ||
      !secureTokenEqual(peer.sessionToken, sessionToken)
    ) {
      return { ok: false, reason: "resume_rejected" };
    }

    peer.connected = true;
    peer.disconnectedAt = null;

    return { ok: true, room, peer };
  }

  markDisconnected(roomId: string, peerId: string): boolean {
    const room = this.#rooms.get(roomId);
    const peer = room?.peers.get(peerId);

    if (peer === undefined) {
      return false;
    }

    peer.connected = false;
    peer.disconnectedAt = this.#now();
    return true;
  }

  removePeer(roomId: string, peerId: string): boolean {
    const room = this.#rooms.get(roomId);

    if (room === undefined) {
      return false;
    }

    return room.peers.delete(peerId);
  }

  closeRoom(roomId: string): boolean {
    return this.#rooms.delete(roomId);
  }

  getRoom(roomId: string): RoomRecord | undefined {
    const room = this.#rooms.get(roomId);

    if (room === undefined) {
      return undefined;
    }

    if (room.expiresAt <= this.#now()) {
      this.#rooms.delete(roomId);
      return undefined;
    }

    return room;
  }

  expireRooms(): readonly string[] {
    const now = this.#now();
    const expired: string[] = [];

    for (const [roomId, room] of this.#rooms) {
      if (room.expiresAt <= now) {
        this.#rooms.delete(roomId);
        expired.push(roomId);
      }
    }

    return expired;
  }

  #createPeer(): PeerRecord {
    return {
      peerId: randomId(12),
      sessionToken: randomId(32),
      connected: true,
      disconnectedAt: null,
    };
  }
}
