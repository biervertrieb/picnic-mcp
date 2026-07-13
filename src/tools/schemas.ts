import { z } from "zod";

export const sellingUnitIdSchema = z
  .string()
  .trim()
  .max(100)
  .regex(/^s\d+$/, "Product ID must start with 's' followed by digits");

export const externalIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, "ID contains unsupported characters");

export const searchQuerySchema = z.string().trim().min(1).max(100);
