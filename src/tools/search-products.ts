import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient, validateAuth } from "./client.js";
import { formatPrice, logError } from "./utility.js";

export function registerSearchProducts(server: McpServer) {
  server.registerTool(
    "search_products",
    {
      title: "Search Products",
      description:
        "Search Picnic products by keyword. Returns product name, price, ID, and unit quantity.",
      inputSchema: z.object({
        query: z.string().describe("Search term, e.g. 'milk' or 'affligem'"),
      }),
    },
    async ({ query }) => {
      try {
        await validateAuth();
        const client = getPicnicClient();
        const results = await client.catalog.search(query);

        if (results.length === 0) {
          return {
            content: [
              { type: "text", text: `No products found for "${query}".` },
            ],
          };
        }

        const lines = results.map((r, i: number) => {
          const price = formatPrice(r.display_price);
          return `${i + 1}. ${r.name} — ${price} (${r.unit_quantity}) · ID: ${r.id}`;
        });

        return {
          content: [
            {
              type: "text",
              text: `Found ${results.length} result${results.length === 1 ? "" : "s"} for "${query}":\n\n${lines.join("\n")}`,
            },
          ],
        };
      } catch (err) {
        logError("search_products", err);
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Search failed: ${message}` }],
          isError: true,
        };
      }
    },
  );
}
