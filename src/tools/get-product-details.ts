import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { sellingUnitIdSchema } from "./schemas.js";
import { formatPrice, logError, publicErrorMessage } from "./utility.js";
import { readOnlyAnnotations } from "./annotations.js";

function cleanProductText(value: string): string {
  return value.replace(/#\([^)]+\)/g, "").trim().slice(0, 4000);
}

export function registerGetProductDetails(server: McpServer, context: AppContext) {
  server.registerTool(
    "get_product_details",
    {
      title: "Get Product Details",
      description:
        "Get full product details including brand, price, allergens, bundles, and similar products.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        productId: sellingUnitIdSchema.describe(
          "Product ID from search_products, e.g. 's11295810'",
        ),
      }),
      outputSchema: z.object({
        id: z.string(),
        name: z.string(),
        price: z.number(),
        unitQuantity: z.string(),
        brand: z.string().nullable(),
        bundles: z.array(
          z.object({ id: z.string(), quantity: z.number(), pricePerUnit: z.number() }),
        ),
        similarProducts: z.array(
          z.object({ id: z.string(), name: z.string(), price: z.number() }),
        ),
      }),
    },
    async ({ productId }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const details = await client.catalog.getProductDetails(productId);

        const price = formatPrice(details.displayPrice);
        const unitPrice = details.unitPrice ? ` (${details.unitPrice})` : "";

        let text = `${details.name}\nID: ${productId}\n`;
        text += `${price}${unitPrice}\n`;
        if (details.brand) text += `Brand: ${details.brand}\n`;
        text += `Quantity: ${details.unitQuantity}\n`;
        if (details.allergens.length > 0)
          text += `Allergens: ${details.allergens.join(", ")}\n`;

        if (details.description) {
          text += `\nDescription:\n${cleanProductText(details.description)}\n`;
        }

        if (details.highlights.length > 0) {
          text += `\nHighlights: ${details.highlights.join(", ")}\n`;
        }

        if (details.bundles.length > 0) {
          text += `\nBundles:\n`;
          for (const b of details.bundles) {
            text += `  - ${b.quantity}x at ${formatPrice(b.pricePerUnit)} per unit · ID: ${b.id}\n`;
          }
        }

        if (details.similarProducts.length > 0) {
          text += `\nSimilar products:\n`;
          for (const s of details.similarProducts.slice(0, 5)) {
            text += `  - ${s.name} — ${formatPrice(s.displayPrice)} · ID: ${s.id}\n`;
          }
        }

        const cleanedDescription = details.description
          ? cleanProductText(details.description)
          : "";
        const infoSections = details.infoSections
          .map((section) => ({
            ...section,
            content: cleanProductText(section.content),
          }))
          .filter(
            (section) =>
              section.content && !cleanedDescription.includes(section.content),
          );
        if (infoSections.length > 0) {
          text += `\nDetails:\n`;
          for (const section of infoSections) {
            text += `\n${section.title}:\n${section.content}\n`;
          }
        }

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            id: productId,
            name: details.name,
            price: details.displayPrice,
            unitQuantity: details.unitQuantity,
            brand: details.brand ?? null,
            bundles: details.bundles.map((bundle) => ({
              id: bundle.id,
              quantity: bundle.quantity,
              pricePerUnit: bundle.pricePerUnit,
            })),
            similarProducts: details.similarProducts.slice(0, 5).map((product) => ({
              id: product.id,
              name: product.name,
              price: product.displayPrice,
            })),
          },
        };
      } catch (err) {
        logError("get_product_details", err);
        const message = publicErrorMessage(err);
        return {
          content: [
            { type: "text", text: `Failed to get product details: ${message}` },
          ],
          isError: true,
        };
      }
    },
  );
}
