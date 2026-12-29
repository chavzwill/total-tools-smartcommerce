import { ArrowUpRight, BriefcaseBusiness, Camera, ChevronDown, ClipboardList, HardHat, MapPin, Search, ShoppingBag, SlidersHorizontal, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import shopImage from "../assets/services/shop-products.jpg";
import projectImage from "../assets/editorial/caribbean-project.webp";
import rentalImage from "../assets/services/equipment-rentals.jpg";
import repairImage from "../assets/services/repairs-service.jpg";
import { go, routeHref } from "../lib/router";
import {
  commerceIntentHref, composeProjectPrompt, emptyProjectBrief, normalizeProjectBrief, PROJECT_BRIEF_KEY,
  stageCommercePhoto, type CommerceIntent, type ProjectBrief,
} from "../lib/commerceIntent";
import { branchAwareHref, getShoppingBranch, isShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, type ShoppingBranch } from "../lib/shoppingBranch";
import "../styles/intent-workspace.css";

const paths = [
  { label: "Shop products", detail: "Products, tools and materials", href: "/products", Icon: ShoppingBag },
  { label: "Rent equipment", detail: "Find equipment for your job", href: "/rentals", Icon: HardHat },
  { label: "Repair & service", detail: "Keep your equipment working", href: "/repairs", Icon: Wrench },
  { label: "Commercial", detail: "Quotes and business purchasing", href: "/commercial", Icon: BriefcaseBusiness },
  { label: "Find a part", detail: "Match your exact model", href: "/parts", Icon: SlidersHorizontal },
] as const;
const starters = [
  { label: "Prepare for an outage", description: "Explore backup power", prompt: "Help me plan reliable backup power for my home.", image: shopImage, position: "center" },
  { label: "Start a site project", description: "Plan equipment and materials", prompt: "Help me choose equipment and materials for a site preparation project.", image: rentalImage, position: "center" },
  { label: "Get equipment running", description: "Identify a repair or part", prompt: "Help me identify the next steps to repair my equipment.", image: repairImage, position: "center" },
] as const;

function readBrief() {
  try { return normalizeProjectBrief(JSON.parse(localStorage.getItem(PROJECT_BRIEF_KEY) || "null")); }
  catch { return undefined; }
}

export default function HeroExperienceV3() {
  const [intent, setIntent] = useState<CommerceIntent>("guided");
  const [brief, setBrief] = useState<ProjectBrief>({ ...emptyProjectBrief });
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<ProjectBrief | undefined>(readBrief);
  const [saveStatus, setSaveStatus] = useState("");
  const [branch, setBranch] = useState<ShoppingBranch>(() => getShoppingBranch());
  const [detailsOpen, setDetailsOpen] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const workspace = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sync = (event: Event) => {
      const next = (event as CustomEvent<{ branch?: unknown }>).detail?.branch;
      if (isShoppingBranch(next)) setBranch(next);
    };
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT, sync);
  }, []);

  const update = (patch: Partial<ProjectBrief>) => { setBrief(current => ({ ...current, ...patch })); setSaveStatus(""); };
  function startProject(task: string) {
    setIntent("guided");
    update({ task });
    workspace.current?.scrollIntoView({block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
    requestAnimationFrame(() => input.current?.focus({preventScroll:true}));
  }
  function saveBrief() {
    const value = normalizeProjectBrief(brief);
    if (!value) return;
    try {
      localStorage.setItem(PROJECT_BRIEF_KEY, JSON.stringify(value));
      setSaved(value);
      setSaveStatus("Saved on this device.");
    } catch { setSaveStatus("This browser could not save the brief."); }
  }
  function clearSaved() {
    try { localStorage.removeItem(PROJECT_BRIEF_KEY); setSaved(undefined); setSaveStatus("Saved brief removed."); }
    catch { setSaveStatus("This browser could not remove the saved brief."); }
  }

  return (
    <section className="sc-intent-home" aria-labelledby="intent-home-title">
      <div className="sc2040-hero">
        <div className="sc2040-hero__editorial">
          <div className="sc2040-hero__image" aria-hidden="true"><img src={projectImage} alt="" width="1672" height="941" fetchPriority="high" /></div>
          <div className="sc2040-hero__text">
            <span className="sc2040-hero__brand">Total Tools <span aria-hidden="true">/</span> SmartCommerce</span>
            <h1 id="intent-home-title">From idea<br />to <em>done.</em></h1>
            <p>Everything you need to build, fix and improve.</p>
            <a href={routeHref(branchAwareHref("/products", branch))} className="sc2040-hero__browse">Explore the catalogue <ArrowUpRight size={18} aria-hidden="true" /></a>
          </div>
        </div>

        <div className="sc2040-command" ref={workspace}>
          <div className="sc2040-command__head">
            <div><h2>What are you working on?</h2><p>Find the right way forward.</p></div>
            <span className="sc2040-branch"><MapPin size={16} aria-hidden="true" />{branch}</span>
          </div>
          <div className="sc2040-command__modes" role="group" aria-label="Choose discovery mode">
            <button type="button" aria-pressed={intent === "guided"} onClick={() => setIntent("guided")}><ClipboardList size={18} aria-hidden="true" /> Plan a project</button>
            <button type="button" aria-pressed={intent === "catalogue"} onClick={() => setIntent("catalogue")}><Search size={18} aria-hidden="true" /> Find products</button>
          </div>
          <form onSubmit={event => {
            event.preventDefault();
            go(commerceIntentHref(intent, intent === "guided" ? composeProjectPrompt(brief) : query, branch));
          }}>
            {intent === "guided" ? (
              <>
                <label className="tt-sr-only" htmlFor="sc-intent-input">Describe your project</label>
                <textarea ref={input} id="sc-intent-input" value={brief.task} onChange={e => update({task: e.target.value})} placeholder="I want to install a water tank at home…" rows={3} maxLength={1200} required />
                <button className="sc2040-details-toggle" type="button" aria-expanded={detailsOpen} aria-controls="sc2040-details" onClick={() => setDetailsOpen(!detailsOpen)}><SlidersHorizontal size={17} aria-hidden="true" /> Add project details <ChevronDown size={17} aria-hidden="true" /></button>
                {detailsOpen && <div className="sc2040-fields" id="sc2040-details">
                  <label>Preferred option<select value={brief.goal} onChange={e => update({goal: e.target.value})}>{["Explore options","Buy","Rent","Repair","Quote"].map(t => <option key={t}>{t}</option>)}</select></label>
                  <label>When do you need it?<select value={brief.timing} onChange={e => update({timing: e.target.value})}>{["Flexible","Today","This week","Later"].map(t => <option key={t}>{t}</option>)}</select></label>
                  <label>Budget (JMD)<input inputMode="decimal" value={brief.budget} onChange={e => update({budget: e.target.value})} maxLength={60} placeholder="Optional" /></label>
                  <label>Measurements or details<input value={brief.dimensions} onChange={e => update({dimensions: e.target.value})} maxLength={250} placeholder="Optional" /></label>
                </div>}
              </>
            ) : (
              <>
                <label className="tt-sr-only" htmlFor="sc-product-query">Search the product catalogue</label>
                <input ref={search} id="sc-product-query" value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, SKU, model or specification" maxLength={500} autoComplete="off" />
                <div className="sc2040-search-suggestions" aria-label="Popular search examples">
                  {["Generator","Pressure washer","Cordless drill"].map(x => <button type="button" key={x} onClick={() => {setQuery(x);search.current?.focus();}}>{x}</button>)}
                </div>
              </>
            )}
            <div className="sc2040-command__actions">
              <button type="button" className="sc2040-photo" onClick={() => photoInput.current?.click()}><Camera size={20} aria-hidden="true" /> Use a photo</button>
              <button type="submit" className="sc2040-submit">{intent === "guided" ? "Build my plan" : "Search catalogue"}<ArrowUpRight size={20} aria-hidden="true" /></button>
              <input ref={photoInput} hidden type="file" accept="image/*" onChange={e => {
                const file = e.target.files?.[0]; e.target.value = "";
                if (file) { stageCommercePhoto(file); go("/product-match?source=upload"); }
              }} />
            </div>
          </form>
          {intent === "guided" && <div className="sc2040-brief">
            <button type="button" onClick={saveBrief} disabled={!brief.task.trim()}>Save brief on this device</button>
            {saved && <><button type="button" onClick={() => { setBrief(saved); setDetailsOpen(true); setSaveStatus("Saved brief restored."); }}>Resume</button><button type="button" onClick={clearSaved}>Remove</button></>}
            <span role="status">{saveStatus}</span>
          </div>}
        </div>
      </div>

      <nav className="sc2040-direct" aria-label="Shop and service destinations">
        {paths.map(({label, detail, href, Icon}) => <a key={href} href={routeHref(branchAwareHref(href, branch))}><Icon size={23} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span><ArrowUpRight size={16} aria-hidden="true" /></a>)}
      </nav>

      <div className="sc2040-start">
        <header><h2>Start with your project</h2><p>Pick a starting point, or describe something entirely different.</p></header>
        <div className="sc2040-start__grid">
          {starters.map(s => <button type="button" key={s.label} onClick={() => startProject(s.prompt)}><img src={s.image} alt="" loading="lazy" style={{objectPosition:s.position}} /><div><span>{s.description}</span><strong>{s.label}</strong><ArrowUpRight size={22} aria-hidden="true" /></div></button>)}
        </div>
      </div>
    </section>
  );
}
