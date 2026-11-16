# Local HTTPS for two-PC audio tests

This optional Docker profile serves the web client and signaling on the same HTTPS origin using Caddy's local certificate authority. It is a LAN development setup, not a production deployment or application-layer media E2EE.

## Start

Set `LAN_HOST` in `.env` to the server PC's reachable LAN IPv4 address or a hostname that both PCs resolve to that server. Example:

```env
LAN_HOST=192.168.1.10
```

```sh
docker compose --profile https up --build -d
```

Open `https://192.168.1.10:8443` on both PCs, substituting the configured address. The default without `LAN_HOST` is `https://localhost:8443`. Changing `LAN_HOST` requires recreating the HTTPS service with the command above.

TCP port 8443 must be reachable between the PCs, and the LAN must allow direct peer traffic for WebRTC. The `/ws` route proxies signaling internally to rendezvous; HTTPS clients do not connect to port 8080. Existing HTTP localhost development on port 5173 remains available.

## Trust the development certificate

Export only the public root certificate:

```sh
mkdir -p .local-certs
docker compose --profile https cp https:/data/caddy/pki/authorities/local/root.crt .local-certs/yourvoice-root.crt
```

Transfer this public certificate to the second PC using a trusted channel. Import it as a trusted certificate authority on both test PCs, including the browser's certificate store when separate, then restart the browsers. On Debian/Ubuntu, the system-store commands are:

```sh
sudo cp .local-certs/yourvoice-root.crt /usr/local/share/ca-certificates/yourvoice-local.crt
sudo update-ca-certificates
```

On Windows, import it into Trusted Root Certification Authorities for the test user; on macOS, import it into Keychain Access and explicitly trust this CA. Browser-specific trust configuration may also be required. Do not bypass certificate warnings or disable browser security. A trusted page should show `window.isSecureContext === true` and expose `navigator.mediaDevices` in DevTools.

The CA private key stays in the Docker `caddy_data` volume. Do not export that volume or its private keys to other PCs. Removing the volume creates a new CA next time, requiring certificate trust to be updated. After testing, remove the development CA from your trust stores if it is no longer needed.

## Automated transport smoke

After a local build, with Node 22 installed:

```sh
NODE_EXTRA_CA_CERTS="$PWD/.local-certs/yourvoice-root.crt" \
HTTPS_URL=https://192.168.1.10:8443 node tests/e2e/https-smoke.mjs
```

With Docker on Linux, from the repository root:

```sh
docker run --rm --network host \
  -v "$PWD:/workspace:ro" -w /workspace \
  -e NODE_EXTRA_CA_CERTS=/workspace/.local-certs/yourvoice-root.crt \
  -e HTTPS_URL=https://192.168.1.10:8443 \
  node:22-alpine node tests/e2e/https-smoke.mjs
```

This verifies HTTPS assets and a WSS ping/pong through the proxy with certificate verification enabled. It does not establish real microphone/audio acceptance.

## Manual acceptance

Repeat the same-PC call checklist in `TESTING.md` using one browser on each PC and the HTTPS address. Allow microphones, exchange audio in both directions, test mute/PTT and record the selected path plus RTT/jitter/loss. Confirm the browser connects to `wss://<LAN_HOST>:8443/ws` without certificate or mixed-content errors. Check logs for unexpected sensitive signaling data after testing.

The old localhost port-8080 firewall instructions do not isolate signaling through this proxy. For this setup, interrupt TCP signaling on port 8443 using a deliberate test procedure while leaving WebRTC media traffic untouched.

Stop the optional proxy without affecting existing HTTP services:

```sh
docker compose --profile https stop https
```

Implementation references: [Caddy local TLS](https://caddyserver.com/docs/caddyfile/directives/tls) and [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
