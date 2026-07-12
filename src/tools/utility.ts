export function formatPrice(cents: number): string {
  return `\u20AC${(cents / 100).toFixed(2)}`;
}
