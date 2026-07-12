import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getPicnicClient } from "./client.js";

export function registerSearchProducts(server: McpServer) {
  server.registerTool(
    "search_products",
    {
      title: "Search Products",
      description: "Search Picnic products by keyword. Returns product name, price, ID, and unit quantity.",
      inputSchema: z.object({ query: z.string().describe("Search term, e.g. 'milk' or 'affligem'") }),
    },
    async ({ query }) => {
      try {
        const client = getPicnicClient();
        const results = await client.catalog.search(query);

        if (results.length === 0) {
          return {
            content: [{ type: "text", text: `No products found for "${query}".` }],
          };
        }

        const lines = results.map((r: any, i: number) => {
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
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text", text: `Search failed: ${message}` }],
          isError: true,
        };
      }
    },
  );
}

function formatPrice(cents: number): string {
  return `\u20AC${(cents / 100).toFixed(2)}`;
}
