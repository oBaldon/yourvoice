import { cp, readFile, writeFile } from "node:fs/promises";

await cp(new URL("../src/index.html", import.meta.url), new URL("../dist/index.html", import.meta.url));
await cp(new URL("../src/styles.css", import.meta.url), new URL("../dist/styles.css", import.meta.url));

const mainUrl = new URL("../dist/main.js", import.meta.url);
const protocolSourceUrl = new URL("../../../packages/protocol/dist/index.js", import.meta.url);
const protocolTargetUrl = new URL("../dist/protocol.js", import.meta.url);

const emittedMain = await readFile(mainUrl, "utf8");
const browserMain = emittedMain.replace(
  /from\s+["']@yourvoice\/protocol["']/g,
  'from "./protocol.js"',
);

if (browserMain.includes("@yourvoice/protocol")) {
  throw new Error("Browser build still contains unresolved @yourvoice/protocol imports");
}

await writeFile(mainUrl, browserMain, "utf8");
await cp(protocolSourceUrl, protocolTargetUrl);
