import { once } from "node:events";
import * as http from "node:http";
import { createFetchProxy } from "remix/fetch-proxy";
import { createHmrReadyFetch, run } from "remix/node-hmr";
import { createRequestListener } from "remix/node-fetch-server";

const hmrProxyPort = Number(process.env.PORT ?? 44100);
const appPort = Number(process.env.APP_PORT ?? hmrProxyPort + 1);
const hmrEventPort = Number(process.env.HMR_EVENT_PORT ?? appPort + 1);

const server = http.createServer();

let shuttingDown = false;
let hmrRunner: ReturnType<typeof run> | undefined;

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());

try {
  server.listen(hmrProxyPort, "127.0.0.1");
  await once(server, "listening");

  if (!shuttingDown) {
    hmrRunner = run("server.ts", {
      env: {
        ...process.env,
        PORT: String(appPort),
        HMR_PROXY_PORT: String(hmrProxyPort),
      },
      nodeArgs: [
        "--env-file-if-exists=.env",
        "--env-file-if-exists=.env.local",
        "--import",
        "remix/node-tsx",
        "--import",
        "remix/component-hmr/node",
      ],
      browserHmrChannel: { port: hmrEventPort },
    });

    server.on(
      "request",
      createRequestListener(
        createHmrReadyFetch(
          hmrRunner,
          createFetchProxy(`http://127.0.0.1:${appPort}`, {
            xForwardedHeaders: true,
          }),
        ),
      ),
    );

    console.log(
      `Development proxy listening on http://127.0.0.1:${hmrProxyPort}`,
    );
  }
} catch (error) {
  console.error(
    `Failed to start HMR on http://127.0.0.1:${hmrProxyPort}:`,
    error,
  );
  shutdown(1);
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() =>
    Promise.resolve(hmrRunner?.close()).finally(() => process.exit(exitCode)),
  );
  server.closeAllConnections();
}
