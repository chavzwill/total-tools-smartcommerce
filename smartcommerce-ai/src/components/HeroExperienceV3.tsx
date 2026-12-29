import { ArrowRight, BriefcaseBusiness, Camera, HardHat, Search, ShoppingBag, Sparkles, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import shopImage from "../assets/services/shop-products.jpg";
import { go, routeHref } from "../lib/router";
import { commerceIntentHref, stageCommercePhoto, type CommerceIntent } from "../lib/commerceIntent";
import { branchAwareHref, getShoppingBranch, isShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, type ShoppingBranch } from "../lib/shoppingBranch";
import "../styles/intent-workspace.css";

const modes = [
  { id: "guided", label: "Describe a job", Icon: Sparkles, placeholder: "What are you working on?", action: "Find my options" },
  { id: "catalogue", label: "Search products", Icon: Search, placeholder: "Product name, model, SKU or specification", action: "Search catalogue" },
] as const;

const examples = {
  guided: ["Power a house during an outage", "Dig a trench for water pipes", "Fix a pressure washer"],
  catalogue: ["Generator", "Pressure washer", "Cordless drill"],
};
const paths = [
  { label: "Shop", detail: "Find products & parts", href: "/products", Icon: ShoppingBag },
  { label: "Rent", detail: "Equipment by job & date", href: "/rentals", Icon: HardHat },
  { label: "Repair", detail: "Identify & service equipment", href: "/repairs", Icon: Wrench },
  { label: "Commercial", detail: "Quotes & business purchasing", href: "/commercial", Icon: BriefcaseBusiness },
] as const;

export default function HeroExperienceV3() {
  const [intent, setIntent] = useState<CommerceIntent>("guided");
  const [prompt, setPrompt] = useState("");
  const [branch, setBranch] = useState<ShoppingBranch>(() => getShoppingBranch());
  const photoInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = modes.find((mode) => mode.id === intent)!;

  useEffect(() => {
    const sync = (event: Event) => {
      const next = (event as CustomEvent<{ branch?: unknown }>).detail?.branch;
      if (isShoppingBranch(next)) setBranch(next);
    };
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT, sync);
  }, []);

  return (
    <section className="sc-intent-home" aria-labelledby="intent-home-title">
      <div className="sc-intent-home__frame">
        <div className="sc-intent-home__workspace">
          <h1 id="intent-home-title">One job.<br /><em>Every option.</em></h1>
          <p className="sc-intent-home__intro">Know what you need? Search it. Starting with a job or a problem? We'll help you find the right way forward.</p>
          <div className="sc-intent-console">
            <div className="sc-intent-console__modes" role="group" aria-label="Choose how to find what you need">
              {modes.map(({ id, label, Icon }) => (
                <button key={id} type="button" aria-pressed={intent === id} onClick={() => setIntent(id)}><Icon size={19} aria-hidden="true" />{label}</button>
              ))}
            </div>
            <form onSubmit={(event) => {
              event.preventDefault();
              go(commerceIntentHref(intent, prompt, branch));
            }}>
              <label htmlFor="sc-intent-input" className="tt-sr-only">{active.placeholder}</label>
              <input ref={input} id="sc-intent-input" placeholder={active.placeholder} value={prompt} onChange={(event) => setPrompt(event.target.value)} maxLength={2200} autoComplete="off" />
              <div className="sc-intent-console__actions">
                <button type="button" className="sc-intent-console__photo" onClick={() => photoInput.current?.click()}><Camera size={20} aria-hidden="true" /> Use a photo</button>
                <button type="submit" className="sc-intent-console__submit">{active.action}<ArrowRight size={20} aria-hidden="true" /></button>
              </div>
              <input ref={photoInput} type="file" accept="image/*" hidden onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                stageCommercePhoto(file);
                go("/product-match?source=upload");
              }} />
            </form>
            <div className="sc-intent-console__examples" aria-label="Example searches">
              <span>Try:</span>
              {examples[intent].map((example) => <button key={example} type="button" onClick={() => { setPrompt(example); input.current?.focus(); }}>{example}</button>)}
            </div>
          </div>
          <p className="sc-intent-home__context">Shopping from <strong>{branch}</strong> · Availability and prices are subject to provider verification.</p>
        </div>
        <div className="sc-intent-home__visual">
          <img src={shopImage} alt="" width="1200" height="675" fetchPriority="high" />
          <div className="sc-intent-home__visual-caption"><strong>Built around the work.</strong><span>Tools, equipment and service — in one place.</span></div>
        </div>
        <nav className="sc-intent-home__paths" aria-label="Continue directly">
          {paths.map(({ label, detail, href, Icon }) => (
            <a key={href} href={routeHref(branchAwareHref(href, branch))}><Icon size={24} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span><ArrowRight className="sc-intent-home__path-arrow" size={18} aria-hidden="true" /></a>
          ))}
          <a href={routeHref(branchAwareHref("/parts", branch))} className="sc-intent-home__parts"><Wrench size={23} aria-hidden="true" /><span><strong>Parts finder</strong><small>Match an exact model</small></span><ArrowRight className="sc-intent-home__path-arrow" size={18} aria-hidden="true" /></a>
        </nav>
      </div>
    </section>
  );
}
