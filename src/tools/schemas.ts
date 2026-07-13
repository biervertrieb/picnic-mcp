import { z } from "zod";

export const sellingUnitIdSchema = z
  .string()
  .trim()
  .regex(/^s\d+$/, "Product ID must start with 's' followed by digits");
