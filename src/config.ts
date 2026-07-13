import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";
import { DEFAULT_API_VERSION } from "./constants.js";

const configSchema = z.object({
  PICNIC_AUTH_KEY: z.string().trim().min(1).optional(),
  PICNIC_COUNTRY_CODE: z.enum(["NL", "DE", "FR"]).default("NL"),
  PICNIC_API_VERSION: z
    .string()
    .trim()
    .regex(/^\d+$/)
    .default(DEFAULT_API_VERSION),
});

export function parseConfig(env: NodeJS.ProcessEnv) {
  return configSchema.parse(env);
}

const regions = {
  NL: { locale: "nl-NL", timeZone: "Europe/Amsterdam" },
  DE: { locale: "de-DE", timeZone: "Europe/Berlin" },
  FR: { locale: "fr-FR", timeZone: "Europe/Paris" },
} as const;

function toAppConfig(parsed: ReturnType<typeof parseConfig>) {
  return {
    authKey: parsed.PICNIC_AUTH_KEY,
    countryCode: parsed.PICNIC_COUNTRY_CODE,
    apiVersion: parsed.PICNIC_API_VERSION,
    ...regions[parsed.PICNIC_COUNTRY_CODE],
  } as const;
}

export type AppConfig = ReturnType<typeof toAppConfig>;

export let config: AppConfig = toAppConfig(parseConfig(process.env));

export function loadConfig(
  envFile = process.env.PICNIC_ENV_FILE || path.resolve(process.cwd(), ".env"),
): AppConfig {
  dotenv.config({ path: envFile, quiet: true });
  config = toAppConfig(parseConfig(process.env));
  return config;
}
