const rendezvous = process.env.RENDEZVOUS_URL ?? "http://127.0.0.1:8080";
const web = process.env.WEB_URL ?? "http://127.0.0.1:5173";

async function waitFor(url, attempts = 30) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      lastError = new Error(`${url} returned ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw lastError ?? new Error(`Timed out waiting for ${url}`);
}

const health = await waitFor(`${rendezvous}/health`);
const healthJson = await health.json();
if (healthJson.status !== "ok") throw new Error("Unexpected health payload");

const version = await waitFor(`${rendezvous}/version`);
const versionJson = await version.json();
if (versionJson.protocolVersion !== "0.3.1") {
  throw new Error(`Unexpected protocol version: ${versionJson.protocolVersion}`);
}

const index = await waitFor(`${web}/`);
const html = await index.text();
if (!html.includes("YourVoice")) throw new Error("Web UI did not render expected shell");

console.log("smoke ok");
