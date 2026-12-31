import { Eye, Heart, Scale, ShoppingCart, Star } from "lucide-react";
import { getCommerceDataMode } from "../../data/providerMode";
import { equipmentHref, getEquipmentFamily, isEquipmentProduct } from "../../lib/equipmentWorkspace";
import { offersService } from "../../lib/storefrontServices";
import { money } from "../../lib/format";
import { go, routeHref } from "../../lib/router";
import type { Product } from "../../types";

type Props = {
  product: Product;
  wished: boolean;
  compared: boolean;
  onWishlist: (id: string) => void;
  onCompare: (id: string) => void;
  onAdd: (id: string) => void;
};

function formatConnectedPrice(product: Product) {
  if (!(product.price > 0)) return "Price unavailable";
  const currency = product.currency || "JMD";
  try {
    return new Intl.NumberFormat("en-JM", { style: "currency", currency, maximumFractionDigits: 2 }).format(product.price);
  } catch {
    return `${currency} ${product.price.toLocaleString("en-JM")}`;
  }
}

export default function ProductTile({ product, wished, compared, onWishlist, onCompare, onAdd }: Props) {
  const connected = getCommerceDataMode() === "connected";
  const equipment = isEquipmentProduct(product);
  const detailHref = routeHref(equipment ? equipmentHref({family:getEquipmentFamily(product),productId:product.id}) : `/product/${product.id}`);
  const keySpec = Object.entries(product.specs || {}).find(([, value]) => value?.trim());
  const purchaseBlockedReason = connected ? product.purchaseBlockedReason || (!(product.price > 0) ? "Price unavailable" : undefined) : "Live price unavailable";

  const handleCompare = () => {
    if (compared) {
      go("/compare");
      return;
    }
    onCompare(product.id);
  };

  return (
    <article className="demo-product-card sc-product-card">
      <a className="demo-product-card__image" href={detailHref}>
        <img src={product.image} alt={product.name} loading="lazy" decoding="async" />
        {connected && product.badge ? <span>{product.badge}</span> : null}
        {offersService("rentals") && product.rentable ? <b>Rentable</b> : null}
      </a>
      <div className="demo-product-card__body">
        <small className="sc-product-card__category">{product.category}<span aria-hidden="true"> · </span><span>SKU {product.sku}</span></small>
        <a className="sc-product-card__title" href={detailHref}><h3>{product.name}</h3></a>
        {keySpec ? <p className="sc-product-card__spec"><strong>{keySpec[0]}:</strong> {keySpec[1]}</p> : null}
        {connected && product.rating > 0 && product.reviews > 0 ? <div className="demo-rating"><Star size={14} fill="currentColor" /> {product.rating} <span>({product.reviews})</span></div> : null}
        <div className="sc-product-card__commerce">
          {connected ? <><strong className="demo-price">{formatConnectedPrice(product)}</strong>{product.indexedCataloguePrice&&product.price>0&&<small>Catalogue price · verify in details</small>}<p className="demo-stock">{product.stockStatus || "Availability unavailable"}</p></> : <><strong className="demo-price">{product.price > 0 ? money(product.price) : "Price verified at checkout"}</strong><p className="sc-product-card__preview-note">Demo catalogue · purchasing is unavailable until live data is verified.</p></>}
        </div>
        <button className="demo-add-button" disabled={Boolean(purchaseBlockedReason)} onClick={() => { if (!purchaseBlockedReason) onAdd(product.id); }} type="button"><ShoppingCart size={17} /> {purchaseBlockedReason || "Add to Cart"}</button>
        <div className="demo-card-tools" aria-label={`More actions for ${product.name}`}>
          <button className={compared ? "active" : ""} onClick={handleCompare} type="button" aria-pressed={compared}><Scale size={15} /> {compared ? "View Compare" : "Add to Compare"}</button>
          <button className={wished ? "active" : ""} onClick={() => onWishlist(product.id)} type="button" aria-pressed={wished}><Heart size={15} fill={wished ? "currentColor" : "none"} /> {wished ? "Saved" : "Save"}</button>
          <a href={routeHref(`/product/${product.id}`)}><Eye size={15} /> Details</a>
        </div>
      </div>
    </article>
  );
}
