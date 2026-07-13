import PicnicClient from "picnic-api";
import { config, type AppConfig } from "../config.js";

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

const AUTH_VALIDATION_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20_000;
const NON_CANCELLABLE_MUTATIONS = new Set([
  "addProductToCart",
  "addProductsToCart",
  "removeProductFromCart",
  "removeGroupFromCart",
  "clearCart",
  "setDeliverySlot",
  "confirmOrder",
  "cancelDelivery",
]);

export function shouldTimeoutRequest(method: PropertyKey): boolean {
  return !NON_CANCELLABLE_MUTATIONS.has(String(method));
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("The Picnic request timed out.")),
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

function createClient(
  authKey: string,
  clientConfig: AppConfig,
): PicnicClientInstance {
  const raw = new PicnicClient({
    countryCode: clientConfig.countryCode,
    authKey,
    apiVersion: clientConfig.apiVersion,
  });
  const proxies = new WeakMap<object, object>();
  const wrap = (target: object): object => {
    const existing = proxies.get(target);
    if (existing) return existing;
    const proxy = new Proxy(target, {
      get(object, property) {
        const value = Reflect.get(object, property);
        if (typeof value === "function") {
          return (...args: unknown[]) => {
            const result = Reflect.apply(value, object, args);
            return result instanceof Promise && shouldTimeoutRequest(property)
              ? withTimeout(result, REQUEST_TIMEOUT_MS)
              : result;
          };
        }
        return value && typeof value === "object" ? wrap(value) : value;
      },
    });
    proxies.set(target, proxy);
    return proxy;
  };
  return wrap(raw) as PicnicClientInstance;
}

export interface PicnicAccess {
  validateAuth(): Promise<void>;
  getClient(): PicnicClientInstance;
}

export class PicnicGateway implements PicnicAccess {
  private client: PicnicClientInstance | null = null;
  private validationPromise: Promise<void> | null = null;
  private validatedAt = 0;

  constructor(private readonly clientConfig: AppConfig = config) {}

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
      throw new Error(
        "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
      );
    }

    this.validationPromise = (async () => {
      const candidate = createClient(authKey, this.clientConfig);
      try {
        await candidate.cart.getCart();
        this.client = candidate;
        this.validatedAt = Date.now();
      } catch (err) {
        this.client = null;
        this.validatedAt = 0;
        const message = err instanceof Error ? err.message : String(err);
        if (/401|403|unauthorized|invalid|expired|token/i.test(message)) {
          throw new Error(
            "Your Picnic auth key has expired or is invalid. Please run 'npm run get-auth-key' to refresh it.",
          );
        }
        throw err;
      } finally {
        this.validationPromise = null;
      }
    })();
    return this.validationPromise;
  }

  getClient(): PicnicClientInstance {
    if (this.client) return this.client;
    if (!this.clientConfig.authKey) {
      throw new Error(
        "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
      );
    }
    this.client = createClient(this.clientConfig.authKey, this.clientConfig);
    return this.client;
  }
}

// Re-export SDK types so individual tool files can import them directly.
export type { Cart, OrderArticle, QuantityDecorator };
export type { Delivery, DeliveryDetail, DeliveryPosition, DeliveryScenario };
export type { ProductDetails };
