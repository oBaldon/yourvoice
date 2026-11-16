# Validation — 2026-11-16

Revision: `1593a55`. No application code changed during validation.

## Automated results

Executed with `node:22-alpine` through Docker because Node/npm were not on the host PATH:

```sh
docker run --rm --user "$(id -u):$(id -g)" \
  -e npm_config_cache=/tmp/npm-cache \
  -v "$PWD:/workspace" -w /workspace node:22-alpine \
  sh -c 'npm ci && npm run typecheck && npm test && npm run build'
```

- Dependency installation: passed.
- Typecheck: passed.
- Rendezvous: 17 tests passed.
- Web build/configuration/helpers: 15 tests passed.
- Connectivity: 4 tests passed.
- Protocol: 7 tests passed.
- Total: 43 passed, 0 failed, 0 skipped.
- Production build: passed.

## Docker results

`docker compose up --build -d` succeeded; rendezvous became healthy and web started.

```sh
docker run --rm --network host \
  -v "$PWD:/workspace" -w /workspace node:22-alpine npm run smoke
```

- Smoke: passed (`smoke ok`), covering health, protocol version and web shell.
- `/main.js`, `/protocol.js`, `/connectivity.js`: HTTP 200.
- Startup logs contained only service-start events; no SDP, ICE candidates or session tokens observed. This does not replace inspecting logs after real calls.
- Services left running for manual validation at `http://localhost:5173`.

## Pending manual acceptance

Not executed in this session: real microphone capture, audible bidirectional audio, mute/PTT, browser ICE statistics, signaling outage recovery and expired-session behavior. Automated checks do not establish these outcomes.

Follow `docs/TESTING.md`: first the same-PC two-browser call, then signaling interruption and expired-session scenarios. Keep rendezvous running during interruption tests because room state is in memory. Record browser versions, audio results, redacted selected-path diagnostics and reconnect outcomes before accepting Milestone 2A.3.

## User feedback after manual call

The user reported that functionality was working as expected and requested clearer visual feedback for PTT. Browser versions and individual signaling fault-injection outcomes were not supplied, so those specific scenarios remain unconfirmed. Subsequent PTT UI changes require a new browser check.

## Follow-up regression validation

After the PTT changes, the full typecheck, test and build gates passed again: 44 tests passed, none failed or skipped (18 rendezvous, 15 web, 4 connectivity, 7 protocol).

Added a WebSocket integration regression that waits for the server's actual disconnect-timeout event, confirms that the expired guest's old token cannot resume, and verifies that an explicit fresh join receives a different peer ID and occupies the released slot without exceeding two members. The test does not use a fixed sleep to guess when expiry happened.

Successful resume within grace was already covered. These server tests do not verify preservation of browser audio during signaling interruptions; the manual scenarios in `docs/TESTING.md` remain pending.

## User-reported signaling interruption results

- Short interruption: audio continued, signaling moved to `reconnecting` and recovered to `connected`.
- 30-second interruption: audio continued, status changed several times, and intermittent echo was reported. The supplied post-recovery screenshots show both peers with signaling, ICE and media connected, one signaling interruption, an IPv6 UDP host-to-host selected path, and reported packet loss of 0%.
- Expired-session acceptance remains unconfirmed: elapsed firewall-block time does not establish how long the server observed a disconnected membership. The server starts its grace timer only when it detects the socket disconnect.
- Echo source is undetermined. Repeat with isolated audio devices/headphones before attributing it to duplicate playback or reconnect logic.

The user subsequently reported uninterrupted voice during the 60-second interruption as well. Post-recovery diagnostics again showed connected signaling and media. Audio continuity and signaling recovery are manually confirmed; browser session expiry remains unconfirmed.

## Local HTTPS implementation

Added an optional Caddy profile with a local CA, same-origin WSS signaling and certificate-trust instructions in `docs/LOCAL_HTTPS.md`. Full typecheck, build and 45 tests passed (18 rendezvous, 16 web, 4 connectivity, 7 protocol). Trusted HTTPS asset fetches and a WSS ping/pong through Caddy passed without disabling certificate verification. Real two-PC microphone/audio acceptance remains pending.

The user repeated the interruption for approximately 60 seconds and reported uninterrupted voice while the client retried signaling. Post-recovery screenshots again show signaling, ICE and media connected on both sides, one signaling interruption and an IPv6 UDP host-to-host path. Continuity of audio and signaling recovery are accepted for these same-PC runs. Browser session-expiry behavior remains unconfirmed; increasing the packet-block duration alone did not establish server-observed membership expiry.
