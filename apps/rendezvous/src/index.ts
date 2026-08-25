import { PROTOCOL_VERSION } from "@yourvoice/protocol";

import { loadConfig } from "./config.js";
import {
  createRendezvousServer,
  serverOptionsFromConfig,
} from "./server.js";

const config = loadConfig();
const server = createRendezvousServer(serverOptionsFromConfig(config));

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      level: "info",
      event: "rendezvous.started",
      host: config.host,
      port: config.port,
      buildVersion: config.buildVersion,
      protocolVersion: PROTOCOL_VERSION,
    }),
  );
});

function shutdown(signal: NodeJS.Signals): void {
  console.log(
    JSON.stringify({
      level: "info",
      event: "rendezvous.shutdown",
      signal,
    }),
  );

  server.close((error) => {
    if (error !== undefined) {
      console.error(
        JSON.stringify({
          level: "error",
          event: "rendezvous.shutdown_failed",
        }),
      );

      process.exitCode = 1;
      return;
    }

    process.exitCode = 0;
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
