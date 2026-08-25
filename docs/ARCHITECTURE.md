# YourVoice vNext Architecture

## Product invariant

YourVoice remains:

**start → share → talk → close**

No mandatory account, permanent community, workspace, feed, bot ecosystem or persistent voice history.

## Trust invariant

No YourVoice server component may possess enough material to decrypt application-layer E2EE media.

Milestone 1B does not yet implement that E2EE layer, so the UI explicitly distinguishes WebRTC transport encryption from future YourVoice E2EE.

## Milestone 1B topology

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

No default third-party STUN server is configured in 1B. Project-operated/public STUN selection is part of the connectivity milestone. STUN will aid candidate discovery; it will not be described as a universal solution for NAT/CGNAT.

TURN/YourVoice Relay remains a future fallback.

## Reconnect

Signaling and media are separate failure domains.

- WebSocket loss triggers bounded reconnect and `room.resume`.
- An established P2P media path may continue while signaling is unavailable.
- Host-side ICE failure triggers `restartIce()` and renegotiation.
- Reconnect must not intentionally create duplicate peer connections.

This is an initial implementation, not the final reconnect state machine.

## Diagnostics

The browser uses local WebRTC stats to show:

- connection/ICE state;
- selected candidate pair;
- IPv4/IPv6 family when available;
- UDP/TCP;
- local/remote candidate type;
- RTT.

Raw IP addresses are deliberately not rendered by the default UI.

## Next architecture steps

1. extract RTC/connectivity logic into `packages/rtc` and `packages/connectivity`;
2. add deliberate STUN/configuration and network-lab coverage;
3. harden reconnect/ICE restart;
4. add WebRTC Encoded Transform application E2EE;
5. authenticated key agreement/epochs/rekey;
6. only later evaluate SFU and Relay.
