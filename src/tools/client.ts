import PicnicClient from "picnic-api";
import { config, type AppConfig } from "../config.js";
import { AUTH_VALIDATION_TTL_MS } from "../constants.js";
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

const REQUEST_TIMEOUT_MS = 20_000;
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

function withReadDeadline<TArgs extends unknown[], TResult>(
  method: (...args: TArgs) => Promise<TResult>,
): (...args: TArgs) => Promise<TResult> {
  return (...args) =>
    withTimeout(method(...args), REQUEST_TIMEOUT_MS).catch((error) => {
      throw normalizeUpstreamError(error);
    });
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
  raw.catalog.search = withReadDeadline(raw.catalog.search.bind(raw.catalog));
  raw.catalog.getProductDetails = withReadDeadline(
    raw.catalog.getProductDetails.bind(raw.catalog),
  );
  raw.cart.getCart = withReadDeadline(raw.cart.getCart.bind(raw.cart));
  raw.cart.getDeliverySlots = withReadDeadline(
    raw.cart.getDeliverySlots.bind(raw.cart),
  );
  raw.cart.getMinimumOrderValue = withReadDeadline(
    raw.cart.getMinimumOrderValue.bind(raw.cart),
  );
  raw.cart.getOrderStatus = withReadDeadline(
    raw.cart.getOrderStatus.bind(raw.cart),
  );
  raw.delivery.getDeliveries = withReadDeadline(
    raw.delivery.getDeliveries.bind(raw.delivery),
  );
  raw.delivery.getDelivery = withReadDeadline(
    raw.delivery.getDelivery.bind(raw.delivery),
  );
  raw.delivery.getDeliveryPosition = withReadDeadline(
    raw.delivery.getDeliveryPosition.bind(raw.delivery),
  );
  raw.delivery.getDeliveryScenario = withReadDeadline(
    raw.delivery.getDeliveryScenario.bind(raw.delivery),
  );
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
