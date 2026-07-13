import PicnicClient from "picnic-api";
import { config } from "../config.js";

import type { Cart } from "picnic-api/lib/domains/cart/types.js";
import type {
  Delivery,
  DeliveryDetail,
  DeliveryPosition,
  DeliveryScenario,
} from "picnic-api/lib/domains/delivery/types.js";
import type { ProductDetails } from "picnic-api/lib/domains/catalog/types.js";

let client: InstanceType<typeof PicnicClient> | null = null;
let validationPromise: Promise<void> | null = null;
let validatedAt = 0;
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

function createClient(authKey: string): InstanceType<typeof PicnicClient> {
  const raw = new PicnicClient({
    countryCode: config.countryCode,
    authKey,
    apiVersion: config.apiVersion,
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
  return wrap(raw) as InstanceType<typeof PicnicClient>;
}

export async function validateAuth(): Promise<void> {
  if (client && Date.now() - validatedAt < AUTH_VALIDATION_TTL_MS) return;
  if (validationPromise) return validationPromise;

  const authKey = config.authKey;
  if (!authKey) {
    throw new Error(
      "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
    );
  }

  validationPromise = (async () => {
    const candidate = createClient(authKey);
    try {
      await candidate.cart.getCart();
      client = candidate;
      validatedAt = Date.now();
    } catch (err) {
      client = null;
      validatedAt = 0;
      const message = err instanceof Error ? err.message : String(err);
      if (/401|403|unauthorized|invalid|expired|token/i.test(message)) {
        throw new Error(
          "Your Picnic auth key has expired or is invalid. Please run 'npm run get-auth-key' to refresh it.",
        );
      }
      throw err;
    } finally {
      validationPromise = null;
    }
  })();
  return validationPromise;
}

export function getPicnicClient(): InstanceType<typeof PicnicClient> {
  if (client) return client;
  // Synchronous check — validateAuth() performs the async probe.
  if (!config.authKey) {
    throw new Error(
      "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
    );
  }
  client = createClient(config.authKey);
  return client;
}

// Re-export SDK types so individual tool files can import them directly.
export type { Cart };
export type { Delivery, DeliveryDetail, DeliveryPosition, DeliveryScenario };
export type { ProductDetails };
