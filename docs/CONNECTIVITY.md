# YourVoice Connectivity

## Principle

Connectivity is a product feature. The software should try direct media paths automatically and translate networking details into simple user-facing states.

Milestone 2A introduces a local connectivity engine. It does not add Relay/TURN and does not claim universal connectivity.

## Path preference

The preferred order remains:

1. direct IPv6/UDP when usable;
2. direct IPv4/ICE using host or server-reflexive candidates;
3. peer-reflexive candidates discovered by ICE;
4. TCP when UDP is unavailable and the browser selects it;
5. future TURN/YourVoice Relay as fallback.

STUN only helps ICE discover mappings. It does not guarantee traversal through every NAT or CGNAT topology.

## Runtime STUN configuration

The web service exposes a same-origin `/runtime-config.json` endpoint containing only validated STUN URLs.

`STUN_URLS` is empty by default. No third-party STUN service is silently enabled.

Accepted format:

```env
STUN_URLS=stun:stun.example.net:3478,stun:[2001:db8::10]:3478
```

Rules:

- at most four entries;
- only `stun:` URLs;
- credentials are rejected;
- TURN is intentionally rejected in this milestone;
- the browser receives only this public connectivity configuration.

## Local diagnostics

The browser derives, locally:

- selected candidate-pair family;
- UDP/TCP;
- host/srflx/prflx/relay candidate type;
- RTT;
- audio jitter;
- packet-loss percentage;
- gathered candidate family/type/protocol summary.

Raw IP addresses are used transiently by browser APIs for classification but are not rendered in the default UI and are not sent as diagnostics to YourVoice servers.

## User-facing states

- `Direct connection available`: connected on a non-relay, non-TCP selected path.
- `Limited network`: connected, but the selected path is constrained (for example TCP or future relay).
- `Direct connection unavailable`: media connection failed/closed.
- `Checking direct connection`: ICE has not yet produced a selected path.

These labels describe observed connectivity, not a guarantee about future reconnects.

## CGNAT

Milestone 2A only exposes a `Likely CGNAT signal` when an address visible to the browser falls inside `100.64.0.0/10`.

This is a heuristic signal, not a definitive NAT diagnosis. Browsers may hide host addresses using mDNS, and many CGNAT deployments cannot be identified reliably from browser-side ICE data alone.

## Privacy

Connectivity diagnostics stay local unless a later opt-in telemetry design explicitly says otherwise.

Do not log or persist:

- complete ICE candidates;
- raw selected IP/port pairs;
- SDP;
- room invite secrets;
- media keys.
