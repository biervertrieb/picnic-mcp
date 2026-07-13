import type { Cart, OrderArticle, QuantityDecorator } from "./client.js";

export function getArticleQuantity(article: OrderArticle): number {
  const quantity = article.decorators?.find(
    (decorator): decorator is QuantityDecorator =>
      decorator.type === "QUANTITY",
  );
  return quantity?.quantity ?? 1;
}

export function getCartProductQuantity(cart: Cart, productId: string): number {
  const analyticsItem = cart.analytics_context_data?.items_list?.find(
    (item) => item.product_id === productId,
  );
  if (analyticsItem) return analyticsItem.quantity;

  return cart.items.reduce(
    (total, line) =>
      total +
      line.items
        .filter((article) => article.id === productId)
        .reduce((sum, article) => sum + getArticleQuantity(article), 0),
    0,
  );
}
