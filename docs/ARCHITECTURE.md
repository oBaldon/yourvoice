# YourVoice vNext Architecture

## Product invariant

YourVoice is a private and ephemeral voice room:

**start → share → talk → close**

The application must remain narrow in scope. The vNext design does not introduce permanent communities, workspaces, social feeds, bots, persistent room history or mandatory accounts.

## Trust model

No component running on YourVoice infrastructure may possess enough material to decrypt E2EE media.

This includes:

- rendezvous/signaling;
- future SFU;
- future TURN/YourVoice Relay;
- reverse proxy;
- ephemeral database/cache, if one is ever introduced;
- logs and observability.

Transport encryption such as WebRTC DTLS-SRTP is necessary but is not sufficient to protect media from an SFU. Application-layer media E2EE will be implemented in the client using WebRTC Encoded Transforms.

## Current topology

Milestone 1A contains only the control-plane foundation:

```text
Browser/CLI test peer
        |
      WSS/WS
        |
  Rendezvous service
        |
 ephemeral in-memory rooms

No media plane exists yet.
```

The rendezvous service exposes:

- `GET /health`
- `GET /version`
- WebSocket `/ws`

## Ephemeral room state

A room contains:

- random room ID;
- random peer IDs;
- host peer ID;
- creation time;
- absolute expiry time;
- connected/disconnected membership state;
- random resume session token per peer.

State exists only in process memory.

The room lifetime is fixed when created. Normal signaling traffic does not extend the TTL.

## Resume state

A peer may temporarily disconnect from signaling and reconnect during a short grace period.

The rendezvous service keeps a random **control-plane session token** to authenticate that resume.

This token:

- is not a media key;
- is not an invite secret;
- cannot derive a media key;
- expires with the room/process state;
- must never be logged.

Future E2EE membership handling will separately decide whether a reconnect preserves an epoch or causes rekey.

## Networking direction

IPv6 remains first-class. The service binds to `::` by default and has been designed not to depend on IPv4-only addressing.

The next RTC milestone will add direct WebRTC P2P and ICE diagnostics. STUN will be used for candidate discovery, not treated as a universal solution to NAT/CGNAT. TURN/Relay remains a later fallback decision based on real direct-connection measurements.

## Media topology roadmap

- **1:1:** prefer WebRTC P2P.
- **3+:** evaluate SFU only after a prototype proves the value and E2EE remains preserved.
- **Relay/TURN:** fallback only when direct paths fail; not an MVP dependency.

## Data minimization

The control plane must not persist:

- audio/media;
- transcripts;
- media keys;
- private identity keys;
- invite fragment secrets;
- full SDP or ICE candidate dumps in normal logs;
- permanent membership history.

Current logs contain only service lifecycle metadata.
