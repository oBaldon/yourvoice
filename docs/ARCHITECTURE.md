# YourVoice vNext Architecture

## Product invariant

YourVoice remains:

**start → share → talk → close**

No mandatory account, permanent community, workspace, feed, bot ecosystem or persistent voice history.

## Trust invariant

No YourVoice server component may possess enough material to decrypt application-layer E2EE media.

Milestone 1B does not yet implement that E2EE layer, so the UI explicitly distinguishes WebRTC transport encryption from future YourVoice E2EE.

## Milestone 2A topology

```text
Browser A                         Browser B
  |                                  |
  |---- WS signaling ----+-----------|
                         |
                  Rendezvous service
                  (no media plane)

Browser A ===== WebRTC P2P audio ===== Browser B
```

The rendezvous service sees signaling metadata (including SDP/ICE in transit) but does not log full SDP/candidate bodies.

## 1:1 policy

Rooms are limited to two peers in this milestone. This prevents an accidental mesh/multiparty product from emerging before the SFU milestone is intentionally designed and tested.

## ICE

The browser gathers host candidates and relays them through signaling.

No default third-party STUN server is configured. Milestone 2A supports explicit `STUN_URLS` runtime configuration so a project-operated or explicitly trusted STUN endpoint can be tested without embedding a third-party dependency.

STUN aids candidate discovery; it is not a universal solution for NAT/CGNAT.

TURN/YourVoice Relay remains a future fallback.

## Reconnect

Signaling and media are separate failure domains.

- WebSocket loss triggers persistent reconnect with capped backoff and `room.resume`; an expired membership stops resume attempts without intentionally closing healthy media.
- An established P2P media path is preserved when either membership expires; the invite is sealed against further joins. Existing members may resume within their own grace period. A resumed member is informed when the invite is sealed.
- Host-side ICE failure triggers `restartIce()` and renegotiation when recovery remains available. After membership expiry, definitive media failure prompts the user to close and start a new session.
- Reconnect must not intentionally create duplicate peer connections.

Voluntary departure still closes media. A sealed signaling room reaching its TTL does not itself terminate preserved media. Connection state alone does not prove audio delivery. This is an initial implementation, not the final reconnect state machine; see [ADR 0002](adr/0002-signaling-expiry-media.md).

## Connectivity engine

`packages/connectivity` contains browser-side classification and analysis logic. It intentionally returns coarse families/types/quality metrics instead of raw IP addresses.

## Diagnostics

The browser uses local WebRTC stats to show:

- connection/ICE state;
- selected candidate pair;
- IPv4/IPv6 family when available;
- UDP/TCP;
- local/remote candidate type;
- RTT;
- jitter;
- packet loss;
- gathered candidate summary;
- conservative likely-CGNAT signal.

Raw IP addresses are deliberately not rendered by the default UI.

## Next architecture steps

1. extract remaining RTC state-machine logic into `packages/rtc`;
2. deploy/test project-operated STUN and expand network-lab coverage;
3. harden reconnect/ICE restart;
4. add WebRTC Encoded Transform application E2EE;
5. authenticated key agreement/epochs/rekey;
6. only later evaluate SFU and Relay.


## Signaling liveness

Control-plane liveness is actively monitored with a small application heartbeat.
A signaling outage and a media-path outage are separate states. Losing
signaling must not automatically tear down a healthy direct WebRTC connection.
Reconnect uses the existing short-lived room resume membership.
