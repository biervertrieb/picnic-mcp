import * as PicnicClient from "picnic-api";
import dotenv from "dotenv";

dotenv.config();

let client: any = null;

export function getPicnicClient(): any {
  if (client) return client;

  const authKey = process.env.PICNIC_AUTH_KEY;
  if (!authKey) {
    throw new Error(
      "No PICNIC_AUTH_KEY set. Copy .env.example to .env and add your auth key."
    );
  }

  client = new (PicnicClient as any).default({
    countryCode: (process.env.PICNIC_COUNTRY_CODE || "NL") as "NL" | "DE" | "FR",
    authKey,
    apiVersion: process.env.PICNIC_API_VERSION || "15",
  });

  return client;
}
