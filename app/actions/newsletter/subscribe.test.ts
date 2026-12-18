import { describe, it } from "remix/test";
import { expect } from "remix/assert";

import { routes } from "../../routes.ts";
import {
  NEWSLETTER_SUBSCRIBE_FRAME_NAME,
  type NewsletterSubscribeFrameContext,
} from "../../ui/public/newsletter-subscribe.tsx";
import { env } from "../../utils/env.ts";
import { newsletterTagIds } from "../../utils/public/newsletter-tags.ts";
import { createRouteTestRouter } from "../../../test/setup.ts";
import type { NewsletterRepository } from "./archive.ts";
import { createNewsletterController } from "./controller.tsx";

const emptyRepository: NewsletterRepository = {
  async listSummaries() {
    return [];
  },
  async getIssue() {
    return null;
  },
  async getImage() {
    return null;
  },
};

describe("Newsletter subscribe route", () => {
  async function submitNewsletter(
    body: URLSearchParams,
    {
      accept = "application/json",
      frame,
      target,
    }: {
      accept?: string;
      frame?: NewsletterSubscribeFrameContext;
      target?: string;
    } = {},
  ) {
    let router = createRouteTestRouter();
    router.map(routes.newsletter, createNewsletterController(emptyRepository));

    let url = new URL(
      routes.newsletter.subscribe.href(),
      "http://localhost:3000",
    );
    if (frame) url.searchParams.set("frame", frame);

    return router.fetch(
      new Request(url, {
        method: "POST",
        headers: {
          Accept: accept,
          ...(target ? { "x-remix-target": target } : {}),
        },
        body,
        redirect: "manual",
      }),
    );
  }

  it("rejects invalid email and tag input", async () => {
    for (let body of [
      new URLSearchParams({ email: "invalid-email" }),
      new URLSearchParams({ email: "" }),
      new URLSearchParams(),
    ]) {
      let invalidEmail = await submitNewsletter(body);
      expect(invalidEmail.status).toBe(400);
      await expect(invalidEmail.json()).resolves.toEqual({
        ok: false,
        error: "Invalid Email",
      });
    }

    for (let tag of ["not-a-number", "123"]) {
      let invalidTag = await submitNewsletter(
        new URLSearchParams({ email: "hello@example.com", tag }),
      );
      expect(invalidTag.status).toBe(400);
      await expect(invalidTag.json()).resolves.toEqual({
        ok: false,
        error: "Invalid Tag",
      });
    }
  });

  it("redirects document form submissions to an HTML result", async (t) => {
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(Response.json({})),
    );

    let success = await submitNewsletter(
      new URLSearchParams({ email: "hello@example.com" }),
      { accept: "text/html" },
    );
    expect(success.status).toBe(303);
    expect(success.headers.get("Cache-Control")).toBe("private, no-store");
    expect(success.headers.get("Location")).toBe(
      `${routes.newsletter.index.href()}?subscription=success`,
    );

    let router = createRouteTestRouter();
    router.map(routes.newsletter, createNewsletterController(emptyRepository));
    let resultPage = await router.fetch(
      new URL(success.headers.get("Location")!, "http://localhost:3000"),
    );
    expect(resultPage.headers.get("Cache-Control")).toBe("private, no-store");
    let resultHtml = await resultPage.text();
    expect(resultHtml).toContain('role="status"');
    expect(resultHtml).toContain("check your email");

    let invalid = await submitNewsletter(
      new URLSearchParams({ email: "invalid-email" }),
      { accept: "text/html" },
    );
    expect(invalid.status).toBe(303);
    expect(invalid.headers.get("Location")).toBe(
      `${routes.newsletter.index.href()}?subscription=invalid-email`,
    );
  });

  it("renders a targeted frame response after subscribing", async (t) => {
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(Response.json({})),
    );

    let response = await submitNewsletter(
      new URLSearchParams({ email: "hello@example.com" }),
      {
        accept: "text/html",
        target: NEWSLETTER_SUBSCRIBE_FRAME_NAME,
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Vary")).toBe("x-remix-target");
    let html = await response.text();
    expect(html).toContain('role="status"');
    expect(html).toContain("check your email");
  });

  it("redirects targeted frame results to their selected fragment", async (t) => {
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(Response.json({})),
    );

    let response = await submitNewsletter(
      new URLSearchParams({ email: "hello@example.com" }),
      {
        accept: "text/html",
        frame: "jam2025",
        target: NEWSLETTER_SUBSCRIBE_FRAME_NAME,
      },
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Vary")).toBe("x-remix-target");
    expect(response.headers.get("Location")).toBe(
      `${routes.jam.y2025.newsletterSignup.href()}?subscription=success`,
    );

    let invalid = await submitNewsletter(
      new URLSearchParams({ email: "invalid-email" }),
      {
        accept: "text/html",
        frame: "jam2025",
        target: NEWSLETTER_SUBSCRIBE_FRAME_NAME,
      },
    );

    expect(invalid.status).toBe(303);
    expect(invalid.headers.get("Location")).toBe(
      `${routes.jam.y2025.newsletterSignup.href()}?subscription=invalid-email`,
    );
  });

  it("subscribes a valid email and allowed tag", async (t) => {
    let requests: Array<{ url: string; init?: RequestInit }> = [];
    t.mock.method(
      globalThis,
      "fetch",
      (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({ url: String(input), init });
        return Promise.resolve(Response.json({}));
      },
    );

    let response = await submitNewsletter(
      new URLSearchParams({
        email: "hello@example.com",
        tag: String(newsletterTagIds.jam2026Updates),
      }),
    );

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(
      "https://api.convertkit.com/v3/forms/1334747/subscribe",
    );
    expect(requests[0].init?.method).toBe("POST");
    expect(requests[0].init?.redirect).toBe("error");
    expect(requests[0].init?.signal).toBeInstanceOf(AbortSignal);
    expect(new Headers(requests[0].init?.headers).get("Content-Type")).toBe(
      "application/json; charset=utf-8",
    );
    expect(JSON.parse(String(requests[0].init?.body))).toEqual({
      api_key: env.CONVERTKIT_KEY,
      email: "hello@example.com",
      tags: [newsletterTagIds.jam2026Updates],
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, error: null });
  });

  it("returns and logs a generic 500 for rejected provider responses", async (t) => {
    let errorSpy = t.mock.method(console, "error", () => {});
    let providerResponses = [
      new Response(JSON.stringify({}), { status: 503 }),
      new Response("not json", { status: 200 }),
      Response.json({ error: "ConvertKit says no" }),
    ];
    t.mock.method(globalThis, "fetch", () =>
      Promise.resolve(providerResponses.shift()!),
    );

    for (let attempt = 0; attempt < 3; attempt++) {
      let response = await submitNewsletter(
        new URLSearchParams({ email: "hello@example.com" }),
      );

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toEqual({
        ok: false,
        error: "Something went wrong",
      });
    }
    expect(errorSpy).toHaveBeenCalledTimes(3);
  });

  it("returns a generic 500 when CONVERTKIT_KEY is missing", async (t) => {
    let errorSpy = t.mock.method(console, "error", () => {});
    let originalKey = env.CONVERTKIT_KEY;
    t.after(() => {
      env.CONVERTKIT_KEY = originalKey;
    });
    env.CONVERTKIT_KEY = undefined;

    let response = await submitNewsletter(
      new URLSearchParams({ email: "hello@example.com" }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "Something went wrong",
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });

  it("returns a generic 500 when ConvertKit is unavailable", async (t) => {
    let errorSpy = t.mock.method(console, "error", () => {});
    t.mock.method(globalThis, "fetch", () =>
      Promise.reject(new Error("network unavailable")),
    );

    let response = await submitNewsletter(
      new URLSearchParams({ email: "hello@example.com" }),
      {
        accept: "text/html",
        target: NEWSLETTER_SUBSCRIBE_FRAME_NAME,
      },
    );

    expect(response.status).toBe(500);
    expect(await response.text()).toContain('role="alert"');
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
