import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  registerAddToCart,
  registerClearCart,
  registerGetCart,
  registerRemoveFromCart,
} from "./tools/cart.js";
import {
  registerCancelDelivery,
  registerGetCurrentOrderStatus,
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
import { createAppContext, type AppContext } from "./context.js";
import { SERVER_VERSION } from "./constants.js";

export function createServer(context: AppContext = createAppContext()): McpServer {
  const server = new McpServer({
    name: "picnic-mcp",
    version: SERVER_VERSION,
  });

  registerSearchProducts(server, context);
  registerGetProductDetails(server, context);
  registerGetCart(server, context);
  registerAddToCart(server, context);
  registerRemoveFromCart(server, context);
  registerClearCart(server, context);
  registerGetDeliverySlots(server, context);
  registerSetDeliverySlot(server, context);
  registerPlaceOrder(server, context);
  registerGetDeliveries(server, context);
  registerGetCurrentOrderStatus(server, context);
  registerGetDeliveryDetails(server, context);
  registerCancelDelivery(server, context);
  registerTrackDelivery(server, context);

  return server;
}
