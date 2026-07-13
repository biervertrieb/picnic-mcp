import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  registerAddToCart,
  registerClearCart,
  registerGetCart,
  registerRemoveFromCart,
} from "./tools/cart.js";
import {
  registerCancelDelivery,
  registerGetDeliveries,
  registerGetDeliveryDetails,
  registerTrackDelivery,
} from "./tools/deliveries.js";
import {
  registerGetDeliverySlots,
  registerSetDeliverySlot,
} from "./tools/delivery-slots.js";
import { registerGetProductDetails } from "./tools/get-product-details.js";
import { registerPlaceOrder } from "./tools/place-order.js";
import { registerSearchProducts } from "./tools/search-products.js";

export function createServer(): McpServer {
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

  return server;
}
