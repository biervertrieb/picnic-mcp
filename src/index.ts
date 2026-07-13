import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import dotenv from "dotenv";
import { registerSearchProducts } from "./tools/search-products.js";
import { registerGetProductDetails } from "./tools/get-product-details.js";
import {
  registerGetCart,
  registerAddToCart,
  registerRemoveFromCart,
  registerClearCart,
} from "./tools/cart.js";
import {
  registerGetDeliverySlots,
  registerSetDeliverySlot,
} from "./tools/delivery-slots.js";
import { registerPlaceOrder } from "./tools/place-order.js";
import {
  registerGetDeliveries,
  registerGetDeliveryDetails,
  registerCancelDelivery,
  registerTrackDelivery,
} from "./tools/deliveries.js";

dotenv.config();

const server = new McpServer({
  name: "picnic-mcp",
  version: "1.0.0",
});

registerSearchProducts(server);
registerGetProductDetails(server);
registerGetCart(server);
registerAddToCart(server);
registerRemoveFromCart(server);
registerClearCart(server);
registerGetDeliverySlots(server);
registerSetDeliverySlot(server);
registerPlaceOrder(server);
registerGetDeliveries(server);
registerGetDeliveryDetails(server);
registerCancelDelivery(server);
registerTrackDelivery(server);

const transport = new StdioServerTransport();
await server.connect(transport);

console.error("Picnic MCP Server running on stdio");
