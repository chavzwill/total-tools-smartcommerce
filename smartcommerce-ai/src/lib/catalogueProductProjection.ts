import type { CommerceProduct, InventoryAvailability, ProductCategory, ProductPricing } from "../platform/contracts";
import type { Category, Product } from "../types";

function pricingBranchId(price: ProductPricing) {
  const value = price.metadata?.branchId;
  return typeof value === "string" && value ? value : undefined;
}

function providerPrice(product: CommerceProduct, branchId?: string) {
  const pricing = (product.pricing || []).filter(p=>p.metadata?.liveVerified!==false&&p.metadata?.source!=="preview_catalogue");
  const branchPrices = branchId ? pricing.filter((price) => pricingBranchId(price) === branchId) : [];
  const unboundPrices = pricing.filter((price) => pricingBranchId(price) === undefined);
  const candidates=branchPrices.length?branchPrices:unboundPrices;
  const selected=candidates.length===1?candidates[0]:undefined;
  if (!selected||typeof selected.currency!=="string"||!/[A-Za-z]{3}/.test(selected.currency)||selected.currency.length!==3||product.metadata?.source==="preview_catalogue") return undefined;
  const amount = selected.salePrice ?? selected.listPrice;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0) return undefined;
  return { amount, currency: selected.currency.toUpperCase() };
}

export function verifiedInventory(record: InventoryAvailability | undefined) {
  if(!record||record?.metadata?.liveVerified === false||record?.metadata?.source === "preview_catalogue"||record.status==="unknown")return false;
  const q=record.quantityAvailable;
  if(q!==undefined&&(typeof q!=="number"||!Number.isFinite(q)||q<0))return false;
  if(q===0&&(record.status==="in_stock"||record.status==="low_stock"))return false;
  if(q!==undefined&&q>0&&record.status==="out_of_stock")return false;
  return true;
}

function inventoryRecord(records: InventoryAvailability[] | undefined, branchId?: string) {
  if (!records?.length) return undefined;
  if (!branchId) return undefined;
  const matches=records.filter((item) => String(item.branchId || "") === branchId);
  return matches.length===1?matches[0]:undefined;
}

function stockText(records: InventoryAvailability[] | undefined, branchId?: string, branchName?: string) {
  if (!branchId || !branchName) return "Choose a branch to confirm live pickup stock";
  const record = inventoryRecord(records, branchId);
  if (!record) return `${branchName}: availability not confirmed`;
  if (!verifiedInventory(record) || record.status === "unknown") return `${branchName}: live stock not verified`;
  const quantity = typeof record.quantityAvailable === "number" && Number.isFinite(record.quantityAvailable) && record.quantityAvailable>=0
    ? ` · ${record.quantityAvailable} provider-listed available`
    : "";
  switch (record.status) {
    case "in_stock": return `${branchName}: in stock${quantity}`;
    case "low_stock": return `${branchName}: low stock${quantity}`;
    case "out_of_stock": return `${branchName}: out of stock`;
    case "reserved": return `${branchName}: currently reserved${quantity}`;
    case "backordered": return `${branchName}: backordered`;
    default: return `${branchName}: ${String(record.status).replace(/_/g, " ")}${quantity}`;
  }
}

function purchaseBlockedReason(product: CommerceProduct, records: InventoryAvailability[] | undefined, branchId?: string, branchName?: string) {
  if (product.purchasable === false) return product.rentable ? "Rental only" : "Not available for purchase";
  const verifiedPrice = providerPrice(product, branchId);
  // A catalog entry without a positive POS price must never expose an
  // ordinary checkout action. The connected product card already labels
  // zero/missing amounts as "Price unavailable".
  if (!verifiedPrice || verifiedPrice.amount <= 0) return "Price unavailable";
  if (!branchId || !branchName) return undefined;
  const record = inventoryRecord(records, branchId);
  if (!record || !verifiedInventory(record)) return undefined;
  if (record.status === "out_of_stock") return `Out of stock at ${branchName}`;
  if (typeof record.quantityAvailable === "number" && Number.isFinite(record.quantityAvailable) && record.quantityAvailable <= 0) {
    return `No provider-listed stock at ${branchName}`;
  }
  return undefined;
}

export function toCatalogueCategory(category: ProductCategory, fallbackImage:string): Category {
  return {
    name: category.name,
    description: category.description || "",
    image: fallbackImage,
    icon: category.name.slice(0, 2).toUpperCase(),
  };
}

export function toCatalogueProduct(
  product: CommerceProduct,
  categories: Map<string, ProductCategory>,
  records: InventoryAvailability[] | undefined,
  branchId?: string,
  branchName?: string,
  fallbackImage:string="",
): Product {
  const firstCategoryId = product.categoryIds?.[0];
  const categoryName = (firstCategoryId && categories.get(String(firstCategoryId))?.name) || "Uncategorized";
  // Scope inventory to its exact product before any branch status or purchase decision.
  const scoped=records?.filter(record=>String(record.productId)===String(product.id));
  const actualImage=[...(product.images||[])].sort((a,b)=>(a.position||0)-(b.position||0)).find(item=>typeof item.url==="string"&&item.url.trim())?.url||null;
  const price = providerPrice(product, branchId);
  return {
    id: String(product.id),
    name: product.name,
    sku: product.sku || String(product.id),
    category: categoryName,
    department: categoryName,
    price: price?.amount || 0,
    currency: price?.currency,
    indexedCataloguePrice:product.metadata?.indexedCataloguePrice===true,
    equipmentKind:product.metadata?.equipmentKind==="machine"||product.metadata?.equipmentKind==="part"?product.metadata.equipmentKind:undefined,
    equipmentOemClaimCount:typeof product.metadata?.equipmentOemClaimCount==="number"?product.metadata.equipmentOemClaimCount:undefined,
    stockStatus: stockText(scoped, branchId, branchName),
    badge: product.rentable ? "Rental offered" : "Connected item",
    image: actualImage||fallbackImage,
    tags: product.tags || [],
    rating: 0,
    reviews: 0,
    purchasable: product.purchasable,
    purchaseBlockedReason: purchaseBlockedReason(product, scoped, branchId, branchName),
    rentable: product.rentable,
    repairable: product.repairable,
    equipmentImage:actualImage,
    equipmentIntelligenceStatus:product.metadata?.equipmentIntelligenceStatus==="approved"?"approved":product.metadata?.equipmentIntelligenceStatus==="conflict"?"conflict":undefined,
    equipmentDiagram:product.metadata?.equipmentIntelligenceStatus==="approved"?product.equipmentDiagram:undefined,
    description: product.description || "",
    specs: {
      ...Object.fromEntries(Object.entries(product.attributes || {}).map(([key, value]) => [key, String(value ?? "")])),
      ...(product.brand ? { Brand: product.brand } : {}),
    },
  };
}
