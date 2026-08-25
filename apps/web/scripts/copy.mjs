import { cp, readFile, writeFile } from "node:fs/promises";

await cp(new URL("../src/index.html", import.meta.url), new URL("../dist/index.html", import.meta.url));
await cp(new URL("../src/styles.css", import.meta.url), new URL("../dist/styles.css", import.meta.url));

const mainUrl = new URL("../dist/main.js", import.meta.url);
const protocolSourceUrl = new URL("../../../packages/protocol/dist/index.js", import.meta.url);
const protocolTargetUrl = new URL("../dist/protocol.js", import.meta.url);
const connectivitySourceUrl = new URL("../../../packages/connectivity/dist/index.js", import.meta.url);
const connectivityTargetUrl = new URL("../dist/connectivity.js", import.meta.url);

const emittedMain = await readFile(mainUrl, "utf8");
const browserMain = emittedMain
  .replace(
    /from\s+["']@yourvoice\/protocol["']/g,
    'from "./protocol.js"',
  )
  .replace(
    /from\s+["']@yourvoice\/connectivity["']/g,
    'from "./connectivity.js"',
  );

if (browserMain.includes("@yourvoice/protocol") || browserMain.includes("@yourvoice/connectivity")) {
  throw new Error("Browser build still contains unresolved YourVoice workspace imports");
}

await writeFile(mainUrl, browserMain, "utf8");
await cp(protocolSourceUrl, protocolTargetUrl);
await cp(connectivitySourceUrl, connectivityTargetUrl);
