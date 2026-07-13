import PicnicClient from "picnic-api";
import { config, type AppConfig } from "../config.js";
import {
  AUTH_VALIDATION_TTL_MS,
  REQUEST_TIMEOUT_MS,
} from "../constants.js";
import {
  AuthenticationError,
  RequestTimeoutError,
  normalizeUpstreamError,
} from "../errors.js";

import type {
  Cart,
  OrderArticle,
} from "picnic-api/lib/domains/cart/types.js";
import type { QuantityDecorator } from "picnic-api/lib/types/common.js";
import type {
  Delivery,
  DeliveryDetail,
  DeliveryPosition,
  DeliveryScenario,
} from "picnic-api/lib/domains/delivery/types.js";
import type { ProductDetails } from "picnic-api/lib/domains/catalog/types.js";

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new RequestTimeoutError()),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export type PicnicClientInstance = InstanceType<typeof PicnicClient>;

type PicnicHttpClient = Pick<
  PicnicClientInstance,
  "baseHeaders" | "picnicHeaders" | "url"
>;

export async function sendPicnicRequest<TResponse>(
  http: PicnicHttpClient,
  method: "GET" | "POST" | "PUT" | "DELETE",
  requestPath: string,
  data: unknown = null,
  includePicnicHeaders = false,
  isImageRequest = false,
  timeoutMs = REQUEST_TIMEOUT_MS,
  fetchRequest: typeof fetch = fetch,
): Promise<TResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = new Headers({
      ...http.baseHeaders,
      ...(includePicnicHeaders && http.picnicHeaders),
    });
    const requestUrl = /^https?:\/\//.test(requestPath)
      ? requestPath
      : `${http.url}${requestPath}`;
    const response = await fetchRequest(requestUrl, {
      method,
      headers,
      body: data ? JSON.stringify(data) : null,
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new AuthenticationError();
      }
      throw new Error(`Picnic API returned HTTP ${response.status}.`);
    }
    if (isImageRequest) return (await response.arrayBuffer()) as TResponse;
    if (response.body !== null) return (await response.json()) as TResponse;
    return undefined as TResponse;
  } catch (error) {
    if (controller.signal.aborted) throw new RequestTimeoutError({ cause: error });
    throw normalizeUpstreamError(error);
  } finally {
    clearTimeout(timer);
  }
}

function createClient(
  authKey: string,
  clientConfig: AppConfig,
): PicnicClientInstance {
  const raw = new PicnicClient({
    countryCode: clientConfig.countryCode,
    authKey,
    apiVersion: clientConfig.apiVersion,
  });
  raw.sendRequest = ((method, requestPath, data, includeHeaders, imageRequest) =>
    sendPicnicRequest(
      raw,
      method,
      requestPath,
      data,
      includeHeaders,
      imageRequest,
    )) as typeof raw.sendRequest;
  return raw;
}

export interface PicnicAccess {
  validateAuth(): Promise<void>;
  getClient(): PicnicClientInstance;
}

export class PicnicGateway implements PicnicAccess {
  private client: PicnicClientInstance | null = null;
  private validationPromise: Promise<void> | null = null;
  private validatedAt = 0;

  constructor(
    private readonly clientConfig: AppConfig = config,
    private readonly clientFactory: (
      authKey: string,
      clientConfig: AppConfig,
    ) => PicnicClientInstance = createClient,
  ) {}

  async validateAuth(): Promise<void> {
    if (
      this.client &&
      Date.now() - this.validatedAt < AUTH_VALIDATION_TTL_MS
    ) {
      return;
    }
    if (this.validationPromise) return this.validationPromise;

    const authKey = this.clientConfig.authKey;
    if (!authKey) {
      throw new AuthenticationError();
    }

    this.validationPromise = (async () => {
      const candidate = this.clientFactory(authKey, this.clientConfig);
      try {
        await candidate.cart.getCart();
        this.client = candidate;
        this.validatedAt = Date.now();
      } catch (err) {
        this.client = null;
        this.validatedAt = 0;
        throw normalizeUpstreamError(err);
      } finally {
        this.validationPromise = null;
      }
    })();
    return this.validationPromise;
  }

  getClient(): PicnicClientInstance {
    if (this.client) return this.client;
    if (!this.clientConfig.authKey) {
      throw new AuthenticationError();
    }
    this.client = this.clientFactory(
      this.clientConfig.authKey,
      this.clientConfig,
    );
    return this.client;
  }
}

// Re-export SDK types so individual tool files can import them directly.
export type { Cart, OrderArticle, QuantityDecorator };
export type { Delivery, DeliveryDetail, DeliveryPosition, DeliveryScenario };
export type { ProductDetails };
