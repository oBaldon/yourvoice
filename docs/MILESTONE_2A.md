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
