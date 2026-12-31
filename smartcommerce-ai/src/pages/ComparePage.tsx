import { Scale, ArrowRight, X } from "lucide-react";
import Container from "../components/shared/Container";
import { useResolvedCatalogueProducts } from "../lib/useResolvedCatalogueProducts";
import { getCommerceDataMode } from "../data/providerMode";
import { money } from "../lib/format";
import { routeHref } from "../lib/router";

type Props = {
  compared: string[];
  onCompare: (id: string) => void;
  onAdd: (id: string) => void;
};

export default function ComparePage({ compared, onCompare }: Props) {
  const resolved=useResolvedCatalogueProducts(compared);
  const products=resolved.products;
  const connected = getCommerceDataMode() === "connected";
  const specKeys = Array.from(new Set(products.flatMap((product) => Object.keys(product.specs || {})))).slice(0, 10);

  return (
    <div className="demo-page sc-compare-page">
      <section className="demo-page-hero">
        <Container>
          <span>Product comparison</span>
          <h1>Compare the details that change the decision.</h1>
          <p>Review specifications, pricing context, availability, and purchase actions side by side.</p>
        </Container>
      </section>
      <Container size="wide" className="demo-page-content">
        {resolved.loading?<div role="status" className="demo-empty">Checking selected products…</div>:null}
        {resolved.unresolved.length>0&&<div role="status" className="demo-empty"><p>Some selected products could not be confirmed.</p>{resolved.unresolved.map(id=><button key={id} onClick={()=>onCompare(id)}>Remove unavailable item {id}</button>)}</div>}
        {!resolved.loading&&!products.length ? (
          <div className="demo-empty">
            <Scale size={38} />
            <h2>No products selected for comparison</h2>
            <p>Add products from search, category, wishlist, or product discovery.</p>
            <a href={routeHref("/products")}>Browse products</a>
          </div>
        ) : (
          <div className="sc-compare-table-wrap">
            <table className="sc-compare-table">
              <thead>
                <tr>
                  <th scope="col">Detail</th>
                  {products.map((product) => (
                    <th scope="col" key={product.id}>
                      <a href={routeHref(`/product/${product.id}`)}>{product.name}</a>
                      <button type="button" onClick={() => onCompare(product.id)} aria-label={`Remove ${product.name} from comparison`}><X size={15} /> Remove</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr><th scope="row">Category</th>{products.map((product) => <td key={product.id}>{product.category}</td>)}</tr>
                <tr><th scope="row">SKU</th>{products.map((product) => <td key={product.id}>{product.sku || "—"}</td>)}</tr>
                <tr><th scope="row">Price</th>{products.map((product) => <td key={product.id}>{connected && product.price > 0 ? money(product.price) : "Verified at checkout"}</td>)}</tr>
                <tr><th scope="row">Availability</th>{products.map((product) => <td key={product.id}>{connected ? product.stockStatus || "Check availability" : "Provider validation required"}</td>)}</tr>
                {specKeys.map((key) => <tr key={key}><th scope="row">{key}</th>{products.map((product) => <td key={product.id}>{product.specs?.[key] || "—"}</td>)}</tr>)}
                <tr>
                  <th scope="row">Action</th>
                  {products.map((product) => <td key={product.id}><a className="demo-add-button" href={routeHref(`/product/${product.id}`)}>Verify price &amp; stock <ArrowRight size={16} /></a></td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Container>
    </div>
  );
}
