# YourVoice

Minimal private voice chat: **start → share → talk → close**.

YourVoice vNext is direct-first, ephemeral, account-optional and designed so YourVoice infrastructure never needs enough key material to decrypt E2EE media.

The project is intentionally not a Discord/Slack/Teams replacement.

## Current milestone

**Milestone 2A — Connectivity Engine**

Implemented:

- browser client at `http://localhost:5173`;
- ephemeral room create/join over WebSocket;
- signaling protocol `0.4.0`;
- targeted `rtc.offer`, `rtc.answer` and `ice.candidate` relay;
- WebRTC 1:1 P2P audio;
- mute and hold-to-talk;
- local selected-candidate-pair diagnostics;
- IPv4/IPv6 family, candidate type and UDP/TCP display;
- local RTT, jitter and packet-loss diagnostics;
- configurable STUN endpoints with no third-party default;
- user-facing direct/limited/unavailable network states;
- signaling resume with bounded backoff;
- host-side ICE restart on media-path failure;
- two-participant room limit for this milestone;
- Docker healthcheck and retry-based smoke test;
- strict signaling payload validation and no SDP/candidate logging.

Not implemented yet:

- application-layer media E2EE;
- cryptographic invite proof / fragment secret;
- project-operated production STUN deployment;
- measured robust cross-network connectivity;
- authenticated identity/fingerprints;
- multiparty SFU;
- TURN/YourVoice Relay.

**Security status:** The current project does not yet implement application-layer media E2EE. WebRTC DTLS-SRTP protects transport but must not be presented as YourVoice application E2EE. Application-layer E2EE is planned for a later milestone.

## Development

Requirements:

- Node.js 22+
- npm 10+
- Docker with Compose

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Run services locally in separate terminals:

```sh
npm run dev:rendezvous
npm run dev:web
```

Open:

```text
http://localhost:5173
```

Docker:

```sh
docker compose up --build -d
npm run smoke
docker compose down
```

## Manual validation

For microphone/audio calls between two PCs, use the optional [local HTTPS setup](docs/LOCAL_HTTPS.md).

See `docs/TESTING.md` and `docs/MILESTONE_1B.md`.

Milestone 1B acceptance includes a real same-machine two-browser audio call. LAN testing is useful for ICE/path validation, but microphone capture on another PC requires a secure context (HTTPS) in normal browsers; plain `http://LAN_IP:5173` is not the supported secure-context path.

## Repository layout

```text
apps/
  web/             Browser P2P voice client
  rendezvous/      Ephemeral control plane
  host/            Future multiparty host work

packages/
  protocol/        Versioned signaling schema/types
  rtc/             Reserved for RTC engine extraction
  connectivity/    Local connectivity classification and analysis helpers
  crypto/          Future media E2EE/key protocol
  identity/        Future device identity/fingerprints
  shared/

workers/
  e2ee-transform/  Future encoded-frame E2EE worker

tests/
  e2e/
  network/
  crypto/
  adversarial/
  load/
```

See [the roadmap](docs/ROADMAP.md), `docs/ARCHITECTURE.md`, `docs/CONNECTIVITY.md`, `docs/PROTOCOL.md`, `docs/SECURITY.md`, `docs/TESTING.md` and `docs/MILESTONE_2A.md`.


## Troubleshooting

### `Invalid room.join payload`

The join field accepts either the raw Room ID or the full invite URL. Current builds extract the `room` query parameter locally before signaling. If an older build sends the whole URL as `roomId`, the rendezvous will reject it by design.

### CSP warning about `ws://[::1]:8080`

Current development builds no longer emit that Chromium-invalid CSP source token. The rendezvous itself continues to bind dual-stack on `::`; local browser development uses `localhost` or `127.0.0.1` for the signaling WebSocket.


### Milestone 2A.1 hardening

Connectivity diagnostics now separate signaling from media, support IPv6-literal local URLs, and record only redacted ICE candidate metadata. See `docs/MILESTONE_2A.md`.


### Signaling liveness

The current 1:1 spike monitors signaling separately from WebRTC media. A
signaling interruption can reconnect/resume without intentionally rebuilding a
healthy direct audio path.


Milestone 2A.3 keeps signaling reconnect attempts persistent after long network outages and exposes expired room-resume state without tearing down healthy P2P media.
