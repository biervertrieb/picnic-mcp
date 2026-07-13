import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT } from "../constants.js";
import { formatPrice, toolError } from "./utility.js";
import { readOnlyAnnotations } from "./annotations.js";
import { searchQuerySchema } from "./schemas.js";

export function registerSearchProducts(server: McpServer, context: AppContext) {
  server.registerTool(
    "search_products",
    {
      title: "Search Products",
      description:
        "Search Picnic products by keyword. Returns product name, price, ID, and unit quantity.",
      annotations: readOnlyAnnotations,
      inputSchema: z.object({
        query: searchQuerySchema.describe(
          "Search term, e.g. 'milk' or 'affligem'",
        ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_SEARCH_LIMIT)
          .optional()
          .default(DEFAULT_SEARCH_LIMIT)
          .describe("Maximum results to return (default: 20, max: 50)"),
      }),
      outputSchema: z.object({
        query: z.string(),
        total: z.number().int(),
        truncated: z.boolean(),
        results: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            price: z.number(),
            unitQuantity: z.string(),
          }),
        ),
      }),
    },
    async ({ query, limit }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const results = await client.catalog.search(query);

        if (results.length === 0) {
          return {
            content: [
              { type: "text", text: `No products found for "${query}".` },
            ],
            structuredContent: {
              query,
              total: 0,
              truncated: false,
              results: [],
            },
          };
        }

        const shown = results.slice(0, limit ?? DEFAULT_SEARCH_LIMIT);
        const lines = shown.map((r, i: number) => {
          const price = formatPrice(r.display_price);
          return `${i + 1}. ${r.name} — ${price} (${r.unit_quantity}) · ID: ${r.id}`;
        });

        const structuredContent = {
          query,
          total: results.length,
          truncated: results.length > shown.length,
          results: shown.map((result) => ({
            id: result.id,
            name: result.name,
            price: result.display_price,
            unitQuantity: result.unit_quantity,
          })),
        };
        return {
          content: [
            {
              type: "text",
              text: `Found ${results.length} result${results.length === 1 ? "" : "s"} for "${query}"${results.length > shown.length ? `; showing ${shown.length}` : ""}:\n\n${lines.join("\n")}`,
            },
          ],
          structuredContent,
        };
      } catch (err) {
        return toolError("search_products", "Search failed", err);
      }
    },
  );
}
