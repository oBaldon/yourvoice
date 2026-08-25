# YourVoice

Minimal private voice chat: start, share, talk, close.

YourVoice vNext is being rebuilt around four product properties:

- **ephemeral by default** — rooms exist only for the session;
- **direct-first** — media should prefer direct WebRTC paths, including IPv6;
- **no account required by default**;
- **end-to-end encrypted media** — the server must never possess enough material to decrypt room media.

The project is intentionally not a Discord/Slack/Teams replacement. Permanent communities, workspaces, social feeds, bots, persistent room history and complex enterprise RBAC are outside the vNext scope unless explicitly introduced later.

## Current milestone

**Milestone 1A — ephemeral rendezvous and signaling control plane**

Implemented:

- HTTP `/health` and `/version`;
- protocol version `0.2.0`;
- WebSocket control channel at `/ws`;
- ephemeral room creation and join;
- random room/peer identifiers;
- connection-bound membership;
- short-lived session token for WebSocket resume;
- reconnect grace period;
- host-authorized room close;
- participant leave notifications;
- fixed room TTL and in-memory state only;
- payload limit and per-connection message rate limit;
- duplicate `messageId` rejection;
- strict runtime validation of signaling envelopes;
- IPv4/IPv6-capable bind (`HOST=::` by default);
- unit and integration tests.

Not implemented yet:

- browser UI;
- WebRTC offer/answer/ICE relay events;
- microphone/audio;
- P2P media;
- STUN diagnostics;
- application-layer media E2EE;
- cryptographic invite proof;
- identity/fingerprint verification;
- SFU;
- TURN/YourVoice Relay.

The current room ID is an unguessable rendezvous identifier, but it is **not the final invitation authentication mechanism**. The vNext invite flow will add a fragment secret and authenticated proof without turning that secret into a permanent media key.

## Development

Requirements:

- Node.js 22+
- npm 10+
- Docker with Compose (for container validation)

Install:

```sh
npm ci
```

Validate:

```sh
npm run typecheck
npm test
npm run build
```

Run locally:

```sh
npm run dev:rendezvous
```

Health:

```sh
curl http://localhost:8080/health
```

Version:

```sh
curl http://localhost:8080/version
```

Docker:

```sh
docker compose up --build
```

## Repository layout

```text
apps/
  web/             Browser client (next milestone)
  rendezvous/      Ephemeral control plane
  host/            Future local runtime / multiparty host work

packages/
  protocol/        Signaling protocol types and validation
  rtc/             WebRTC engine (next milestone)
  connectivity/    ICE/network diagnostics (next milestone)
  crypto/          Media E2EE/key protocol (later milestone)
  identity/        Device identity/fingerprints (later milestone)
  shared/

workers/
  e2ee-transform/  Future WebRTC Encoded Transform worker

tests/
  e2e/
  network/
  crypto/
  adversarial/
  load/

docs/
  ARCHITECTURE.md
  PROTOCOL.md
  SECURITY.md
  TESTING.md
```

## Privacy boundary

The rendezvous service is control-plane infrastructure. It must not receive:

- media keys;
- private identity keys;
- invite fragment secrets;
- audio/media frames;
- recordings or transcripts.

The current milestone stores only ephemeral room membership and resume credentials in memory.

See `docs/ARCHITECTURE.md`, `docs/PROTOCOL.md`, `docs/SECURITY.md` and `docs/TESTING.md`.
