# Milestone 2A — Connectivity Engine

## Goal

Make direct connectivity observable and configurable without turning networking terminology into a requirement for normal users.

## Delivered

- `packages/connectivity` with pure classification/analysis helpers;
- runtime STUN configuration through `STUN_URLS`;
- no default third-party STUN;
- selected path classification;
- IPv4/IPv6/masked-family classification;
- host/srflx/prflx/relay candidate observations;
- RTT, jitter and packet-loss display;
- simple network states;
- conservative likely-CGNAT heuristic;
- unit tests and runtime-config validation tests;
- updated connectivity/security/testing documentation.

## Explicit non-goals

- TURN/YourVoice Relay;
- claiming that STUN solves CGNAT;
- server-side storage of ICE diagnostics;
- automatic telemetry upload;
- application-layer E2EE;
- multiparty/SFU.

## Acceptance

Automated:

```sh
npm ci
npm run typecheck
npm test
npm run build
docker compose up --build -d
npm run smoke
```

Real-browser:

1. same-PC two-browser call still works;
2. `Advanced` shows a selected path;
3. RTT appears when available;
4. jitter/loss become available after receiving audio;
5. raw IP addresses are not rendered;
6. no configured STUN means host-candidate-only behavior;
7. configured STUN is visible through `/runtime-config.json` and may produce `srflx` observations.

See `docs/TESTING.md` for LAN/cross-network test guidance.


## Hotfix 2A.1 — dual-stack and reconnect diagnostics

Manual validation found several behaviors that are now covered explicitly:

- WebSocket signaling URLs are built with the URL parser, so IPv6 literals such as `http://[::1]:5173` produce `ws://[::1]:8080/ws` correctly.
- Development CSP allows the local `ws:` scheme instead of embedding an IPv6 literal source expression rejected by Chromium.
- Local ICE candidates are classified when gathered; only address family, candidate type, protocol, and the conservative likely-CGNAT signal are retained.
- Advanced diagnostics display signaling state separately from media connection state.
- A new join during the reconnect grace period remains rejected; the error now explains that a previous participant may still be reconnecting.
- Loading the web UI through `127.0.0.1` does not force WebRTC media to remain on IPv4. ICE may legitimately converge from an initial IPv4 pair to a higher-priority IPv6 pair.

No environment variables changed in this hotfix.


## Hotfix 2 — signaling liveness and observability

Added after real-browser fault injection showed that an established but idle
WebSocket can remain reported as open while packets are blocked.

Delivered:

- application-level `signal.ping` / `signal.pong`;
- heartbeat timeout detection;
- reconnect scheduling that remains independent from WebRTC media;
- reconnect counter;
- last signaling interruption diagnostic;
- duplicate reconnect-timer protection;
- protocol/server/browser regression tests.

Acceptance:

1. establish P2P audio;
2. interrupt signaling for longer than the heartbeat timeout;
3. confirm signaling changes to reconnecting while `Media` and `ICE` can remain connected;
4. restore signaling;
5. confirm `room.resume` succeeds and the reconnect counter does not double-count one outage;
6. confirm no duplicate audio or peer connection.

This hotfix does not change `.env` or STUN behavior.


## Hotfix 2A.3 — persistent reconnect and expired-session handling

Real-browser fault injection showed that Hotfix 2 stopped reconnecting after six
attempts. That made `Signaling: unavailable` terminal even after the network
returned.

Delivered:

- reconnect attempts continue for as long as a live room session exists;
- exponential startup delays are capped at about 5 seconds and include jitter;
- `unavailable` is observational only and does not stop retries;
- reconnect attempt counters reset only after `room.resumed`, not merely after a
  TCP/WebSocket open;
- resume rejection after the reconnect grace period becomes
  `Signaling: session_expired`;
- an expired signaling membership does not tear down a still-healthy P2P media
  path;
- no automatic fresh `room.join` is performed after expiry because the current
  room ID is not the final authenticated cryptographic rejoin mechanism.

No environment variables changed.


## 2A.3 candidate — signaling expiry and media independence

The approved policy in [ADR 0002](adr/0002-signaling-expiry-media.md) preserves existing media on membership timeout, seals the invite against new joins, allows remaining valid memberships to resume and forbids automatic rejoin after rejection. A sealed room's TTL must not close an already preserved media path. Voluntary leave remains distinct. A failed media path with no recovery available requires the user to close and start a new session.

The automated and interactive procedures are in [SESSION_EXPIRY_ACCEPTANCE.md](SESSION_EXPIRY_ACCEPTANCE.md). This is an implementation candidate; Douglas's real-audio manual acceptance remains pending. The [previous diagnostic](VALIDATION_2A3_SESSION_EXPIRY.md) is historical evidence, not a description of the new policy.
