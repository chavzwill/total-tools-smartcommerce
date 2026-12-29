/** Shared live retail pricing policy for account and guest quotes.
 * Prices are server-provided; do not infer missing tax or use preview fixtures.
 */
import type { CommerceProduct } from "../../platform/contracts.js";
export type QuoteProduct = Pick<CommerceProduct, "id" | "name" | "sku" | "brand" | "active" | "purchasable" | "pricing" | "metadata">;
export type RetailPrice = { amount: number; currency: string; taxInclusive?: boolean; taxRate?: number };

function isPreview(metadata: CommerceProduct["metadata"]) {
  return metadata?.source === "preview_catalogue" || metadata?.liveVerified === false;
}

export function retailPrice(product: QuoteProduct, requireTax = false): RetailPrice | undefined {
  if (product.active === false || product.purchasable === false || isPreview(product.metadata)) return;
  const pricing = Array.isArray(product.pricing) ? product.pricing : [];
  const selected = pricing.find((entry) => Number.isFinite(entry.salePrice)) ||
    pricing.find((entry) => Number.isFinite(entry.listPrice));
  if (!selected || isPreview(selected.metadata)) return;
  const amount = selected.salePrice ?? selected.listPrice;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return;
  const currency = typeof selected.currency === "string" ? selected.currency.toUpperCase() : "";
  // Existing quote/payment schema stores hundredths, not arbitrary currency scales.
  if (!/^[A-Z]{3}$/.test(currency)) return;
  try {
    if (new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits !== 2) return;
  } catch { return; }
  const taxInclusive = typeof selected.taxInclusive === "boolean" ? selected.taxInclusive : undefined;
  const rate = selected.taxRate;
  const taxRate = typeof rate === "number" && Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : undefined;
  // An inclusive amount is already complete. For exclusive prices require
  // an explicit verified rate (including an explicit zero).
  if (requireTax && (taxInclusive === undefined || (taxInclusive === false && taxRate === undefined))) return;
  return { amount, currency, taxInclusive, taxRate };
}

function invalidQuote(): never {
  throw Object.assign(new Error("ITEM_REVALIDATION_FAILED"), { status: 409 });
}

function minor(value: number): number {
  // Total Tools POS rounds each line and then each line's tax to two decimals.
  const rounded = Math.round(Number(value.toFixed(2)) * 100);
  if (!Number.isSafeInteger(rounded) || rounded < 0) invalidQuote();
  return rounded;
}

export function quoteLine(price: RetailPrice, quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 999) invalidQuote();
  if (price.taxInclusive !== true && (price.taxInclusive !== false || price.taxRate === undefined)) invalidQuote();
  const subtotalMinor = minor(price.amount * quantity);
  if (subtotalMinor <= 0) invalidQuote();
  const taxMinor = price.taxInclusive ? 0 : minor(subtotalMinor / 100 * price.taxRate!);
  return { subtotalMinor, taxMinor };
}

export function quoteTotal(subtotalMinor: number, taxMinor: number) {
  const value = subtotalMinor + taxMinor;
  if (!Number.isSafeInteger(subtotalMinor) || !Number.isSafeInteger(taxMinor) ||
      !Number.isSafeInteger(value) || subtotalMinor <= 0 || taxMinor < 0) invalidQuote();
  return value;
}
