# YourVoice vNext Testing

## Current automated tests

Run:

```sh
npm run typecheck
npm test
npm run build
```

Milestone 1A covers:

### Protocol

- valid `room.create` envelope;
- unsupported protocol version rejection;
- unknown field rejection;
- malformed room ID rejection.

### Room store

- fixed TTL expiry;
- participant limit;
- resume token validation;
- connected state restoration.

### Rate limiter

- allowed capacity;
- rejection after capacity;
- window reset.

### HTTP

- `/health`;
- `/version`;
- 404;
- method rejection.

### WebSocket/control plane

- room creation;
- room join;
- peer join notification;
- duplicate `messageId` rejection;
- signaling resume during grace period;
- non-host room-close rejection;
- host room close propagation.

## Docker smoke

Expected manual smoke:

```sh
docker compose up --build -d

curl -fsS http://localhost:8080/health
curl -fsS http://localhost:8080/version
curl -g -fsS 'http://[::1]:8080/health'

docker compose logs rendezvous
docker compose down
```

Expected privacy property: logs contain no room credentials, session tokens or request payloads.

## Next test additions

Milestone 1B / RTC:

- two real browsers;
- WebSocket create/join;
- WebRTC offer/answer;
- ICE candidate relay;
- direct audio A→B and B→A;
- mute/PTT;
- selected candidate pair;
- IPv4/IPv6 diagnostics.

Connectivity lab:

- LAN;
- NAT;
- double NAT;
- likely CGNAT signals;
- IPv4-only;
- IPv6-only;
- dual-stack;
- UDP loss/jitter;
- UDP blocked;
- IP change;
- signaling outage;
- ICE restart.

Crypto phase:

- nonce uniqueness;
- tampering;
- replay;
- epoch transition;
- new member cannot decrypt past media;
- removed member cannot decrypt future media;
- server never receives a media key.

Load testing:

- k6 for HTTP/WebSocket/control plane;
- real WebRTC peers for media/SFU validation.

k6 will not be used as the sole RTP/WebRTC capacity benchmark.
