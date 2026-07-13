import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AppContext } from "../context.js";
import { formatPrice, logError, publicErrorMessage } from "./utility.js";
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
      }),
      outputSchema: z.object({
        query: z.string(),
        total: z.number().int(),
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
    async ({ query }) => {
      try {
        await context.picnic.validateAuth();
        const client = context.picnic.getClient();
        const results = await client.catalog.search(query);

        if (results.length === 0) {
          return {
            content: [
              { type: "text", text: `No products found for "${query}".` },
            ],
            structuredContent: { query, total: 0, results: [] },
          };
        }

        const lines = results.map((r, i: number) => {
          const price = formatPrice(r.display_price);
          return `${i + 1}. ${r.name} — ${price} (${r.unit_quantity}) · ID: ${r.id}`;
        });

        const structuredContent = {
          query,
          total: results.length,
          results: results.map((result) => ({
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
              text: `Found ${results.length} result${results.length === 1 ? "" : "s"} for "${query}":\n\n${lines.join("\n")}`,
            },
          ],
          structuredContent,
        };
      } catch (err) {
        logError("search_products", err);
        const message = publicErrorMessage(err);
        return {
          content: [{ type: "text", text: `Search failed: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
