import type { Middleware } from "remix/router";

interface SecurityHeadersOptions {
  enableStrictTransportSecurity?: boolean;
}

export function securityHeaders({
  enableStrictTransportSecurity = process.env.NODE_ENV === "production",
}: SecurityHeadersOptions = {}): Middleware {
  return async (_context, next) => {
    let response = await next();

    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    response.headers.set(
      "Permissions-Policy",
      "camera=(), geolocation=(), microphone=()",
    );
    if (!response.headers.has("Content-Security-Policy")) {
      response.headers.set(
        "Content-Security-Policy",
        "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
      );
    }

    if (enableStrictTransportSecurity) {
      response.headers.set("Strict-Transport-Security", "max-age=31536000");
    }

    return response;
  };
}
