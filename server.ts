import { serve } from "remix/node-fetch-server";
import { router } from "./app/router.ts";
import { assets } from "./app/utils/assets.ts";
import { warmServer } from "./app/utils/warm-up.ts";

const isHmr = Boolean(
  process.env.NODE_ENV === "development" && process.env.REMIX_NODE_HMR,
);

const port = Number(process.env.PORT ?? 3000);
if (!Number.isFinite(port) || port <= 0) {
  throw new Error(
    `Invalid PORT value "${process.env.PORT ?? ""}". Expected a positive number.`,
  );
}
const hmrProxyPort = process.env.HMR_PROXY_PORT
  ? Number(process.env.HMR_PROXY_PORT)
  : null;
if (
  hmrProxyPort !== null &&
  (!Number.isFinite(hmrProxyPort) || hmrProxyPort <= 0)
) {
  throw new Error(
    `Invalid HMR_PROXY_PORT value "${process.env.HMR_PROXY_PORT ?? ""}". Expected a positive number.`,
  );
}

if (process.env.NODE_ENV === "production") {
  await warmServer(router, `http://localhost:${port}`);
}

const server = await serve({
  port,
  trustProxy: isHmr,
  // Fly terminates TLS (and force_https upgrades plain HTTP), so the app
  // only sees HTTP connections. A fixed protocol keeps request URLs, and
  // the redirects and absolute URLs built from them, on https without
  // trusting client-spoofable forwarded headers.
  protocol: process.env.FLY_APP_NAME ? "https:" : undefined,
  fetch: router.fetch,
});

if (isHmr) {
  let nodeHmr = await import("remix/node-hmr/runtime");
  nodeHmr.emitServerReady();
}

console.log(
  `Server listening on port ${server.port} (http://localhost:${hmrProxyPort ?? server.port})`,
);

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals) {
  if (shuttingDown) {
    await server.stop(true);
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received, shutting down HTTP server...`);

  if (process.env.NODE_ENV === "development") {
    await server.stop(true);
  } else {
    let timeout = setTimeout(() => {
      console.warn("Closing remaining server connections after 30 seconds");
      void server.stop(true);
    }, 30_000);
    timeout.unref();

    await server.stop();
    clearTimeout(timeout);
  }

  try {
    await assets.close();
  } catch (error) {
    console.error("Failed to close asset server:", error);
    process.exitCode = 1;
  }
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
