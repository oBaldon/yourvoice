# YourVoice vNext Testing

## Automated gates

Run from the repository root:

```sh
npm ci
npm run typecheck
npm test
npm run build
```

Milestone 1B automated coverage includes:

### Protocol

- valid room envelopes;
- protocol-version rejection;
- unknown-field rejection;
- malformed identifiers;
- valid `rtc.offer`;
- valid ICE end-of-candidates;
- SDP size rejection;
- malformed ICE candidate rejection.

### Room/control plane

- fixed room TTL;
- two-peer capacity behavior;
- resume token validation;
- message rate limiting;
- `/health` and `/version`;
- create/join;
- duplicate `messageId`;
- signaling resume;
- host-only room close;
- targeted RTC offer relay;
- targeted ICE relay;
- rejection of RTC signaling to a peer outside the room.

### Build/static client

The web client is typechecked with DOM/WebRTC types and compiled to static files without adding a browser framework.


### Invite parsing regression

The web client accepts either:

- a raw room ID; or
- the full invite URL produced by the host.

The client must extract the `room` query parameter locally before sending `room.join`.
The rendezvous schema remains strict and must never accept a full URL as `roomId`.

Regression tests cover this behavior.

### CSP development check

The development CSP intentionally allows WebSocket connections to:

- `ws://localhost:8080`
- `ws://127.0.0.1:8080`

The previously emitted `ws://[::1]:8080` source was removed because Chromium reports it as an invalid CSP source expression. This does not change the rendezvous service's IPv6 bind support; it only avoids an invalid browser CSP token in the local web server.

## Docker smoke

Start:

```sh
docker compose up --build -d
```

The rendezvous service has a Compose healthcheck. The `web` service starts only after rendezvous is healthy.

Then:

```sh
npm run smoke
```

The smoke script retries startup rather than relying on a fixed `sleep`.

It verifies:

- rendezvous `/health`;
- protocol version from `/version`;
- web shell availability.

Finish with:

```sh
docker compose down
```

Privacy check:

```sh
docker compose logs rendezvous
```

Normal logs must not contain:

- room resume tokens;
- full SDP;
- full ICE candidates;
- future invite fragment secrets;
- media keys;
- audio/media payloads.

## Mandatory real-browser test — same PC

Automated tests do not prove microphone capture, WebRTC audio decode/playback or user interaction.

1. Start the stack.
2. Open `http://localhost:5173` in browser A.
3. Open the same URL in a private/incognito window or second supported browser.
4. In A, click **Create room** and allow microphone.
5. Copy the generated invite URL to B.
6. In B, click **Join** and allow microphone.
7. Confirm both sides reach **Direct connection available**.
8. Confirm audible A→B speech.
9. Confirm audible B→A speech.
10. Toggle **Mute** on A and confirm B receives silence while the peer connection remains alive.
11. Repeat mute on B.
12. Hold **PTT** and verify speech is sent only while held.
13. Expand **Advanced** and note:
    - ICE state;
    - connection state;
    - local/remote address family when exposed;
    - candidate type;
    - UDP/TCP;
    - RTT.
14. Close the guest and verify host returns to waiting.
15. Recreate a room; close as host and verify both sessions close.

Important: use headphones or separate audio devices where possible to avoid acoustic feedback when two peers run on one machine.

## Signaling-path interruption test — Linux, optional but recommended

This test isolates TCP signaling on port 8080 while leaving the WebRTC UDP media path untouched.

Establish a call first. Then, in a terminal:

```sh
sudo iptables -I OUTPUT -p tcp --dport 8080 -j REJECT
```

Keep the interruption shorter than `RECONNECT_GRACE_MS` (default 15 seconds), then restore:

```sh
sudo iptables -D OUTPUT -p tcp --dport 8080 -j REJECT
```

Expected:

- an already-established P2P audio path should normally continue while signaling is blocked;
- UI should indicate signaling reconnect;
- signaling should resume after the rule is removed;
- there must not be duplicate remote audio;
- the room process itself must stay running, because room state is intentionally in memory.

Always remove the firewall rule after the test.

Do **not** use `docker compose stop/start rendezvous` as a resume test: restarting the process destroys the intentionally ephemeral in-memory room state.

## Two-PC LAN test

This milestone does not yet ship a reproducible local HTTPS certificate flow.

Normal browsers require a secure context for `getUserMedia()`. `http://localhost` qualifies, while `http://{{LAN_IP}}:5173` normally does not.

Therefore:

- two-PC LAN reachability/signaling tests are useful;
- same-PC localhost remains the mandatory microphone/audio acceptance gate;
- do not normalize disabling browser security as the product flow.

A later connectivity/deployment milestone will add a reproducible HTTPS path for two-PC media testing.

## Different-network test

Not a Milestone 1B acceptance gate.

There is intentionally no default STUN/TURN configuration yet. Cross-NAT direct success therefore must not be interpreted as a product connectivity result.

The connectivity milestone will add deliberate STUN configuration and then test:

- NAT;
- double NAT;
- likely CGNAT;
- IPv4-only;
- IPv6-only;
- dual-stack;
- UDP blocked;
- packet loss/jitter;
- network change;
- ICE restart.

TURN/YourVoice Relay remains a later fallback.

## Future crypto gates

When application-layer E2EE arrives, mandatory tests include:

- nonce uniqueness;
- tamper rejection;
- replay rejection;
- epoch transition;
- new member cannot decrypt past media;
- removed member cannot decrypt future media;
- no media key on rendezvous/SFU/Relay/logs.


## Browser module smoke check

Before functional RTC testing, open Developer Tools and reload the web client.
The browser must load both `/main.js` and `/protocol.js` successfully. Any
`Failed to resolve module specifier` error is a release blocker because it
means no UI event handlers are active.


## Milestone 2A connectivity acceptance

### Runtime configuration

Default mode:

```sh
curl -fsS http://localhost:5173/runtime-config.json
```

Expected:

```json
{"stunUrls":[]}
```

With an explicitly trusted STUN server in `.env`:

```env
STUN_URLS=stun:{{YOUR_STUN_HOST}}:3478
```

recreate the web container:

```sh
docker compose up --build -d --force-recreate web
curl -fsS http://localhost:5173/runtime-config.json
```

The response must contain only the configured public `stun:` URL.

### Same-PC browser regression

Repeat the Milestone 1B audio test. In **Advanced**, confirm:

- Network state;
- selected path;
- RTT when available;
- jitter after incoming audio is flowing;
- packet loss when stats expose counters;
- gathered candidate summary;
- no raw IP address shown.

### Two PCs on the same LAN

Because microphone capture requires a secure context, do not disable browser security as the normal workflow.

Until the local HTTPS milestone lands, use this primarily as a reachability/ICE diagnostic test or run a trusted HTTPS development setup you already control.

When media capture is available, expected direct selected paths are normally `host ↔ host`, often UDP. Record whether IPv4 or IPv6 was selected.

### Different networks

Only run this after configuring a STUN endpoint you explicitly trust.

Useful combinations:

- home broadband ↔ mobile hotspot;
- home broadband ↔ different ISP;
- IPv4-only ↔ dual-stack;
- dual-stack ↔ dual-stack.

Record:

- did ICE connect?;
- selected address family;
- selected candidate types;
- UDP/TCP;
- RTT/jitter/loss;
- whether a likely-CGNAT signal appeared.

A failure is valid data. Do not interpret STUN presence as a guarantee that a direct path must succeed.

TURN/Relay is not available yet, so some NAT/CGNAT/restricted-network combinations are expected to fail.

### Privacy check

After connectivity testing:

```sh
docker compose logs rendezvous web
```

Do not accept logs containing full ICE candidates, SDP dumps, selected raw IP/port pairs, media keys or audio content.
