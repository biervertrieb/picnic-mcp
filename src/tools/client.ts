import PicnicClient from "picnic-api";
import dotenv from "dotenv";

import type { Cart } from "picnic-api/lib/domains/cart/types.js";
import type {
  Delivery,
  DeliveryDetail,
  DeliveryPosition,
  DeliveryScenario,
} from "picnic-api/lib/domains/delivery/types.js";
import type { ProductDetails } from "picnic-api/lib/domains/catalog/types.js";

dotenv.config();

// ─── Singleton client instance ────────────────────────────────────────────────

let client: InstanceType<typeof PicnicClient> | null = null;
let isAuthenticated = false;

export async function validateAuth(): Promise<void> {
  if (isAuthenticated) return;

  const authKey = process.env.PICNIC_AUTH_KEY;
  if (!authKey) {
    throw new Error(
      "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
    );
  }

  try {
    client = new PicnicClient({
      countryCode: (process.env.PICNIC_COUNTRY_CODE || "NL") as
        "NL" | "DE" | "FR",
      authKey,
      apiVersion: process.env.PICNIC_API_VERSION || "15",
    });

    // Touch the cart endpoint to validate the token before returning.
    await client.cart.getCart();
    isAuthenticated = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/invalid|expired|token/i.test(message)) {
      throw new Error(
        "Your Picnic auth key has expired or is invalid. Please run 'npm run get-auth-key' to refresh it.",
      );
    }
    throw err;
  }
}

export function getPicnicClient(): InstanceType<typeof PicnicClient> {
  if (client) return client;
  // Synchronous check — validateAuth() performs the async probe.
  if (!process.env.PICNIC_AUTH_KEY) {
    throw new Error(
      "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key.",
    );
  }
  client = new PicnicClient({
    countryCode: (process.env.PICNIC_COUNTRY_CODE || "NL") as
      "NL" | "DE" | "FR",
    authKey: process.env.PICNIC_AUTH_KEY,
    apiVersion: process.env.PICNIC_API_VERSION || "15",
  });
  return client;
}

// Re-export SDK types so individual tool files can import them directly.
export type { Cart };
export type { Delivery, DeliveryDetail, DeliveryPosition, DeliveryScenario };
export type { ProductDetails };
