import dotenv from "dotenv";
import path from "node:path";
import { z } from "zod";

dotenv.config({
  path: process.env.PICNIC_ENV_FILE || path.resolve(process.cwd(), ".env"),
  quiet: true,
});

const configSchema = z.object({
  PICNIC_AUTH_KEY: z.string().trim().min(1).optional(),
  PICNIC_COUNTRY_CODE: z.enum(["NL", "DE", "FR"]).default("NL"),
  PICNIC_API_VERSION: z.string().trim().regex(/^\d+$/).default("15"),
});

export function parseConfig(env: NodeJS.ProcessEnv) {
  return configSchema.parse(env);
}

const parsed = parseConfig(process.env);

const regions = {
  NL: { locale: "nl-NL", timeZone: "Europe/Amsterdam" },
  DE: { locale: "de-DE", timeZone: "Europe/Berlin" },
  FR: { locale: "fr-FR", timeZone: "Europe/Paris" },
} as const;

export const config = {
  authKey: parsed.PICNIC_AUTH_KEY,
  countryCode: parsed.PICNIC_COUNTRY_CODE,
  apiVersion: parsed.PICNIC_API_VERSION,
  ...regions[parsed.PICNIC_COUNTRY_CODE],
} as const;

export type AppConfig = typeof config;
