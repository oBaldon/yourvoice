# YourVoice vNext Testing

## Automated gates

GitHub Actions runs dependency installation, typecheck, tests, build and Docker smoke on pushes and pull requests. It can also be started with `workflow_dispatch`. CI uses Node.js 22 and an empty STUN configuration. The workflow stops its Compose stack even when validation fails. Real microphone/audio and signaling fault-injection acceptance remain manual gates.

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

Use `docs/LOCAL_HTTPS.md` for the optional reproducible HTTPS profile and certificate-trust setup for two-PC audio tests.

Normal browsers require a secure context for `getUserMedia()`. `http://localhost` qualifies, while `http://{{LAN_IP}}:5173` normally does not.

Therefore:

- two-PC LAN reachability/signaling tests are useful;
- same-PC localhost remains the baseline microphone/audio acceptance gate;
- do not normalize disabling browser security as the product flow.

The optional HTTPS profile now provides the secure-context path for two-PC media testing.

## Different-network test

Not a Milestone 1B acceptance gate.

There is intentionally no default STUN/TURN configuration yet. Cross-NAT direct success therefore must not be interpreted as a product connectivity result.

Milestone 2A supports explicit STUN configuration; real-network coverage remains to be established for:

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

Use the optional profile in `docs/LOCAL_HTTPS.md` for microphone capture on both PCs.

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


## Milestone 2A.1 regression tests

### Fast guest rejoin

Closing a guest tab does not immediately free its membership. During `RECONNECT_GRACE_MS`, a fresh tab without the prior `sessionToken` is a new participant and must not evict the disconnected peer.

Expected during the grace period:

```text
room_full: Previous participant is reconnecting; retry in a few seconds
```

After the server removes the disconnected member, the invite is sealed and a new join is rejected. Use a new room for a new participant.

### Signaling outage on a dual-stack localhost

Blocking only IPv4 with `iptables` does not prove signaling loss when the browser connected over `::1`.

For a same-machine dual-stack test, block both families:

```sh
sudo iptables -I OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -I OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

Keep the outage shorter than `RECONNECT_GRACE_MS`, then remove both rules:

```sh
sudo iptables -D OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -D OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

During the outage, Advanced should show signaling reconnecting while media can remain connected.

### IPv4 versus IPv6 selection

Opening the page through `http://127.0.0.1:5173` does **not** force WebRTC media to IPv4. Candidate gathering covers available interfaces, and ICE can switch from an initial IPv4 selected pair to IPv6. Treat such convergence as valid direct-first behavior.

### IPv6 literal page URL

Opening `http://[::1]:5173` must allow Create room and produce a valid IPv6 WebSocket signaling URL.

### Candidate gathering

Advanced should no longer stay at `Gathered: none observed` when ICE candidates were gathered. It should report deduplicated metadata such as:

```text
IPv4/host/UDP, IPv6/host/UDP
```

Raw addresses must never be rendered or logged.


## Milestone 2A Hotfix 2 — signaling liveness

The browser now sends a small application heartbeat over signaling and expects a
matching pong. The heartbeat exists only to detect a stale control-plane path.
It must not be used as a reason to tear down healthy P2P media.

Advanced diagnostics include:

- `Signaling`;
- `Signaling reconnects`;
- `Last signaling interruption`;
- `ICE`;
- `Media`.

### Deterministic socket interruption

With two peers already talking, inspect signaling sockets:

```sh
ss -tnp | grep ':8080'
```

Then kill the host-side TCP sockets if supported by the local `ss` build, or
temporarily reject both IPv4 and IPv6 signaling paths:

```sh
sudo iptables -I OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -I OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

Keep the block in place longer than the heartbeat timeout so the client can
detect the stale signaling path. Expected while media remains healthy:

```text
Signaling: reconnecting
Signaling reconnects: 1
Media: connected
ICE: connected
```

Remove the rules:

```sh
sudo iptables -D OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -D OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

Expected after recovery:

```text
Signaling: connected
Signaling reconnects: 1
Media: connected
```

There must be no duplicate remote audio, duplicate peer membership or
unnecessary media rebuild.

Always confirm the firewall rules were removed after the test.


## Milestone 2A Hotfix 3 — persistent signaling recovery

For the current policy and manual acceptance procedure, see [SESSION_EXPIRY_ACCEPTANCE.md](SESSION_EXPIRY_ACCEPTANCE.md). The pre-change [diagnostic](VALIDATION_2A3_SESSION_EXPIRY.md) is historical evidence.

Establish a call, then reject both localhost signaling paths:

```sh
sudo iptables -I OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -I OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

Keep the outage long enough to exceed the initial reconnect attempts. Advanced
may report `Signaling: unavailable`, but the client must keep retrying while
healthy media continues.

Remove both rules:

```sh
sudo iptables -D OUTPUT -p tcp -d 127.0.0.1 --dport 8080 -j REJECT
sudo ip6tables -D OUTPUT -p tcp -d ::1 --dport 8080 -j REJECT
```

Two valid outcomes exist:

1. If the server still accepts the membership resume, signaling returns to
   `connected` without rebuilding or duplicating media.
2. If the disconnected membership already expired under
   `RECONNECT_GRACE_MS`, the server rejects resume and Advanced reports
   `Signaling: session_expired`. Existing P2P media may continue, but the
   client must not silently create a fresh unauthenticated membership.

For a deterministic successful-resume test, keep the outage shorter than the
server reconnect grace. For a deterministic expired-session test, confirm the
server actually removed the membership; elapsed packet-block time alone is not
sufficient. Use the harness in [SESSION_EXPIRY_ACCEPTANCE.md](SESSION_EXPIRY_ACCEPTANCE.md).

The reconnect loop must never create simultaneous WebSockets, duplicate peers,
or duplicate remote audio.
