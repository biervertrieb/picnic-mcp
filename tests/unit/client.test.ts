import { describe, expect, it, vi } from "vitest";
import {
  PicnicGateway,
  sendPicnicRequest,
  type PicnicClientInstance,
  withTimeout,
} from "../../src/tools/client.js";
import {
  AuthenticationError,
  RequestTimeoutError,
  UpstreamError,
  normalizeUpstreamError,
} from "../../src/errors.js";

describe("Picnic client utilities", () => {
  const testConfig = {
    authKey: "auth-key",
    countryCode: "NL" as const,
    apiVersion: "15",
    locale: "nl-NL",
    timeZone: "Europe/Amsterdam",
  } as const;

  it("times out stalled requests", async () => {
    await expect(
      withTimeout(new Promise<never>(() => {}), 1),
    ).rejects.toThrow("timed out");
  });

  it("returns settled requests", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100)).resolves.toBe("ok");
  });

  it("normalizes upstream failures without broad invalid matching", () => {
    expect(normalizeUpstreamError(new Error("401 unauthorized"))).toBeInstanceOf(
      AuthenticationError,
    );
    expect(normalizeUpstreamError(new Error("network timeout"))).toBeInstanceOf(
      RequestTimeoutError,
    );
    expect(normalizeUpstreamError(new Error("invalid product"))).toBeInstanceOf(
      UpstreamError,
    );
  });

  it("coalesces concurrent authentication validation", async () => {
    let finishValidation!: () => void;
    const validation = new Promise<void>((resolve) => {
      finishValidation = resolve;
    });
    const client = {
      cart: { getCart: vi.fn(() => validation) },
    } as unknown as PicnicClientInstance;
    const factory = vi.fn(() => client);
    const gateway = new PicnicGateway(testConfig, factory);

    const first = gateway.validateAuth();
    const second = gateway.validateAuth();
    expect(client.cart.getCart).toHaveBeenCalledOnce();
    finishValidation();
    await Promise.all([first, second]);

    expect(factory).toHaveBeenCalledOnce();
    expect(gateway.getClient()).toBe(client);
  });

  it("retries authentication after a failed validation", async () => {
    const client = {
      cart: {
        getCart: vi
          .fn()
          .mockRejectedValueOnce(new Error("invalid product"))
          .mockResolvedValueOnce({}),
      },
    } as unknown as PicnicClientInstance;
    const gateway = new PicnicGateway(testConfig, () => client);

    await expect(gateway.validateAuth()).rejects.toBeInstanceOf(UpstreamError);
    await expect(gateway.validateAuth()).resolves.toBeUndefined();
    expect(client.cart.getCart).toHaveBeenCalledTimes(2);
  });

  it("aborts stalled HTTP requests at the transport boundary", async () => {
    let requestSignal: AbortSignal | undefined;
    const fetchRequest = vi.fn(
      (_input: string | URL | Request, init?: RequestInit) => {
        requestSignal = init?.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      },
    );

    const request = sendPicnicRequest(
      {
        url: "https://example.invalid/api",
        baseHeaders: {},
        picnicHeaders: {},
      },
      "POST",
      "/cart/add_product",
      { product_id: "s123", count: 1 },
      true,
      false,
      1,
      fetchRequest,
    );

    await expect(request).rejects.toBeInstanceOf(RequestTimeoutError);
    expect(requestSignal?.aborted).toBe(true);
  });

  it("returns JSON from successful transport requests", async () => {
    const fetchRequest = vi.fn(async () =>
      new Response(JSON.stringify({ status: "CURRENT" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await expect(
      sendPicnicRequest<{ status: string }>(
        {
          url: "https://example.invalid/api",
          baseHeaders: { authorization: "test" },
          picnicHeaders: { "x-picnic-agent": "test" },
        },
        "GET",
        "/deliveries/summary",
        null,
        true,
        false,
        100,
        fetchRequest,
      ),
    ).resolves.toEqual({ status: "CURRENT" });
    expect(fetchRequest).toHaveBeenCalledOnce();
  });

  it("classifies HTTP authentication failures", async () => {
    const fetchRequest = vi.fn(async () => new Response(null, { status: 401 }));

    await expect(
      sendPicnicRequest(
        {
          url: "https://example.invalid/api",
          baseHeaders: {},
          picnicHeaders: {},
        },
        "GET",
        "/cart",
        null,
        false,
        false,
        100,
        fetchRequest,
      ),
    ).rejects.toBeInstanceOf(AuthenticationError);
  });
});
