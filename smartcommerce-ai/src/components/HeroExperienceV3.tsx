import { ArrowRight, BriefcaseBusiness, Camera, ChevronRight, ClipboardList, HardHat, MapPin, PackageSearch, Search, ShoppingBag, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import shopImage from "../assets/services/shop-products.jpg";
import rentalImage from "../assets/services/equipment-rentals.jpg";
import repairImage from "../assets/services/repairs-service.jpg";
import spatialHome from "../assets/editorial/spatial-home.webp";
import { getCategories, getProducts } from "../data/products";
import { getRentals } from "../data/rentals";
import { getCommerceDataMode } from "../data/providerMode";
import { referenceFitmentCatalog } from "../data/partsReferenceCatalog";
import { buildPartsFitmentIndex } from "../lib/partsFitment";
import { buildEquipmentFamilies, equipmentFamiliesMatching, equipmentHref } from "../lib/equipmentWorkspace";
import explodedPreview from "../assets/editorial/chainsaw-exploded-preview.webp";
import { slugify } from "../lib/format";
import { stageCommercePhoto } from "../lib/commerceIntent";
import { entryError, serviceEntryHref, type CustomerTask, type EntryFields } from "../lib/serviceEntry";
import { offersService, type OptionalService } from "../lib/storefrontServices";
import { go, routeHref } from "../lib/router";
import { branchAwareHref, getShoppingBranch, isShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, type ShoppingBranch } from "../lib/shoppingBranch";
import "../styles/intent-workspace.css";
import "../styles/adaptive-entry.css";

const tasks = [
  {id:"shop",label:"Buy",detail:"Products & materials",Icon:ShoppingBag,href:"/products"},
  {id:"rent",label:"Rent",detail:"Equipment & machines",Icon:HardHat,href:"/rentals",service:"rentals"},
  {id:"repair",label:"Repair",detail:"Service & maintenance",Icon:Wrench,href:"/repairs",service:"repairs"},
  {id:"parts",label:"Find parts",detail:"Model & part numbers",Icon:PackageSearch,href:"/parts"},
  {id:"business",label:"Business",detail:"Quotes & procurement",Icon:BriefcaseBusiness,href:"/commercial"},
  {id:"project",label:"Plan a job",detail:"Requirements & advice",Icon:ClipboardList,href:"/assistant"},
] as const satisfies readonly {id:CustomerTask;label:string;detail:string;Icon:typeof ShoppingBag;href:string;service?:OptionalService}[];

const meta:Record<CustomerTask,{title:string;subtitle:string;action:string;secondary:string;image:string;alt:string}> = {
  shop:{title:"Find what you need.",subtitle:"Search by product name, model, SKU or specification.",action:"Find products",secondary:"Browse all products",image:shopImage,alt:"Professional tools and equipment"},
  rent:{title:"The right equipment for the job.",subtitle:"Choose equipment and your preferred dates. Verify availability before reserving.",action:"Find rental equipment",secondary:"Browse all rentals",image:rentalImage,alt:"Equipment available for industrial and construction work"},
  repair:{title:"Get your equipment working again.",subtitle:"Tell us what needs attention. Review your details before sending a service request.",action:"Continue to repair request",secondary:"Open repair service",image:repairImage,alt:"Technician servicing equipment"},
  parts:{title:"Find the exact replacement.",subtitle:"Search by a model, OEM part number or equipment name.",action:"Find parts",secondary:"Browse equipment and models",image:repairImage,alt:"Technician examining equipment"},
  business:{title:"Get your entire job supplied.",subtitle:"Enter your material list or purchasing requirements. Continue to the quotation workflow.",action:"Prepare request",secondary:"Open business accounts",image:rentalImage,alt:"Industrial machinery and supplies"},
  project:{title:"Work out what your job needs.",subtitle:"Explain your goal and explore suitable options with SmartCommerce.",action:"Build my plan",secondary:"Open project planner",image:spatialHome,alt:"Illustrative Caribbean home showing project areas"},
};

export default function HeroExperienceV3() {
  const [task,setTask]=useState<CustomerTask>("shop");
  const [drafts,setDrafts]=useState<Partial<Record<CustomerTask,EntryFields>>>({});
  const [branch,setBranch]=useState<ShoppingBranch>(()=>getShoppingBranch());
  const [error,setError]=useState("");
  const photo=useRef<HTMLInputElement>(null);
  const [equipmentRevision,setEquipmentRevision]=useState(0);
  useEffect(()=>{
    const refresh=()=>setEquipmentRevision(i=>i+1);
    window.addEventListener("smartcommerce:products-changed",refresh);
    window.addEventListener("smartcommerce:rentals-changed",refresh);
    return()=>{window.removeEventListener("smartcommerce:products-changed",refresh);window.removeEventListener("smartcommerce:rentals-changed",refresh);};
  },[]);
  const equipment=useMemo(()=>{
    const products=getProducts(), fitment=buildPartsFitmentIndex(products,referenceFitmentCatalog);
    return buildEquipmentFamilies(products,offersService("rentals")?getRentals():[],fitment.models);
  },[equipmentRevision]);
  const fields=drafts[task]||{};
  const equipmentMatches=equipmentFamiliesMatching(equipment,fields.query||"").sort((a,b)=>Number(Boolean(b.models.length))-Number(Boolean(a.models.length))||b.products.length-a.products.length).slice(0,4);
  const settings=meta[task];
  const enabled=tasks.filter(item=>!("service" in item)||offersService(item.service));
  const current=enabled.find(item=>item.id===task)||enabled[0];
  const update=(patch:EntryFields)=>{setDrafts(old=>({...old,[task]:{...old[task],...patch}}));setError("");};
  useEffect(()=>{
    const sync=(event:Event)=>{const next=(event as CustomEvent<{branch?:unknown}>).detail?.branch;if(isShoppingBranch(next))setBranch(next);};
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT,sync);
    return ()=>window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT,sync);
  },[]);
  return <section className="sc-adaptive" aria-labelledby="adaptive-title">
    <header className="sc-adaptive__heading">
      <div><h1 id="adaptive-title">What do you need today?</h1><p>Shop, plan and get the job done.</p></div>
      <div className="sc-adaptive__branch"><MapPin size={18} aria-hidden="true"/><span>Shopping from <strong>{branch}</strong></span></div>
    </header>
    <nav className="sc-adaptive__modes" aria-label="Choose a commerce task" style={{gridTemplateColumns:`repeat(${enabled.length}, minmax(0, 1fr))`}}>
      {enabled.map(({id,label,detail,Icon})=><button type="button" key={id} aria-pressed={task===id} onClick={()=>{setTask(id);setError("");}}><Icon size={25} aria-hidden="true"/><span><strong>{label}</strong><small>{detail}</small></span><ChevronRight className="mode-chevron" size={17} aria-hidden="true"/></button>)}
    </nav>
    <div className="sc-adaptive__stage">
      <section className="sc-adaptive__task" aria-label={current.label+" workspace"}>
        <div className="sc-adaptive__task-title"><h2>{settings.title}</h2><p>{settings.subtitle}</p></div>
        <form onSubmit={event=>{event.preventDefault();const problem=entryError(task,fields);if(problem){setError(problem);return;}const next=serviceEntryHref(task,fields,branch);if(next)go(next);}}>
          {(task==="shop"||task==="rent"||task==="parts")&&<label className="sc-adaptive__query"><span>{task==="shop"?"Search product catalogue":task==="rent"?"Equipment or machine":"Equipment model or part number"}</span><div><Search size={21} aria-hidden="true"/><input value={fields.query||""} onChange={e=>update({query:e.target.value})} placeholder={task==="shop"?"e.g. 1/2 inch PVC pipe, cement, chainsaw":task==="rent"?"e.g. excavator, pressure washer":"e.g. MS 362 or OEM part number"} maxLength={task==="shop"?500:task==="rent"?200:300}/></div></label>}
          {task==="rent"&&<div className="sc-adaptive__fields">
            <label>Pickup / start<input type="date" value={fields.start||""} onChange={e=>update({start:e.target.value})}/></label>
            <label>Return / end<input type="date" min={fields.start||undefined} value={fields.end||""} onChange={e=>update({end:e.target.value})}/></label>
            <label className="sc-adaptive__wide">Fulfilment<select value={fields.fulfillment||""} onChange={e=>update({fulfillment:e.target.value})}><option value="">Choose later</option><option value="pickup">Collect at branch</option><option value="delivery">Delivery</option></select></label>
          </div>}
          {task==="repair"&&<div className="sc-adaptive__fields">
            <label>Equipment<input value={fields.equipment||""} onChange={e=>update({equipment:e.target.value})} placeholder="e.g. Pressure washer" maxLength={200}/></label>
            <label>Model / serial (optional)<input value={fields.model||""} onChange={e=>update({model:e.target.value})} placeholder="If known" maxLength={200}/></label>
            <label className="sc-adaptive__wide">What's wrong?<textarea rows={2} value={fields.issue||""} onChange={e=>update({issue:e.target.value})} placeholder="Describe the symptoms" maxLength={700}/></label>
          </div>}
          {task==="business"&&<label className="sc-adaptive__long">Material list or request<textarea rows={4} value={fields.details||""} onChange={e=>update({details:e.target.value})} placeholder="e.g. 200 bags of cement, 50 lengths of steel. Quote for job site delivery." maxLength={700}/></label>}
          {task==="project"&&<label className="sc-adaptive__long">Describe the job<textarea rows={4} value={fields.task||""} onChange={e=>update({task:e.target.value})} placeholder="e.g. Waterproof a roof before the rainy season" maxLength={1200}/></label>}
          {error&&<p className="sc-adaptive__error" role="alert">{error}</p>}
          <div className="sc-adaptive__actions">
            <button type="submit" className="sc-adaptive__primary">{settings.action}<ArrowRight size={21} aria-hidden="true"/></button>
            {task==="shop"||task==="parts"?<button type="button" className="sc-adaptive__photo" onClick={()=>photo.current?.click()}><Camera size={20} aria-hidden="true"/> Search with a photo</button>:<a className="sc-adaptive__direct" href={routeHref(branchAwareHref(current.href,branch))}>{settings.secondary}</a>}
          </div>
          <input type="file" hidden ref={photo} accept="image/*" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file){stageCommercePhoto(file);go("/product-match?source=upload");}}}/>
        </form>
      </section>
      <aside className="sc-adaptive__context" aria-label="Direct routes and related options">
        {task!=="shop"&&<div className="sc-adaptive__context-photo"><img src={settings.image} alt={settings.alt} width="720" height="360" /></div>}
        {task==="shop"&&<div className="sc-machine-launch"><div className="sc-machine-launch__head"><h3>Start with equipment</h3><a href={routeHref("/equipment")}>View all <ArrowRight size={15}/></a></div><div className="sc-machine-launch__grid">{equipmentMatches.map(f=><a href={routeHref(equipmentHref({family:f.name}))} key={f.name}><div>{f.image?<img src={f.image} alt=""/>:getCommerceDataMode()==="preview"&&f.name.toLowerCase()==="chainsaws"?<img src={explodedPreview} alt="Illustrative exploded chainsaw"/>:<PackageSearch size={34}/>}</div><strong>{f.name}</strong><ChevronRight size={15}/></a>)}</div>{!equipmentMatches.length&&<p>No matching equipment family. <a href={routeHref("/equipment")}>Explore equipment</a></p>}</div>}
        <div className="sc-adaptive__context-body">
          <h3>{task==="shop"?"Browse by department":task==="rent"?"Rental services":task==="repair"?"Service options":task==="parts"?"Parts & equipment":task==="business"?"Commercial workspace":"Project tools"}</h3>
          {task==="shop"?<div className="sc-adaptive__context-links">{getCategories().slice(0,4).map(c=><a key={c.name} href={routeHref(branchAwareHref("/category/"+slugify(c.name),branch))}>{c.name}<ChevronRight size={16}/></a>)}<a href={routeHref(branchAwareHref("/categories",branch))}>All departments<ChevronRight size={16}/></a></div>:<div className="sc-adaptive__context-links">
            {task==="rent"&&<><a href={routeHref(branchAwareHref("/rentals",branch))}>Browse rental catalogue<ChevronRight size={16}/></a><a href={routeHref("/account")}>My account & rentals<ChevronRight size={16}/></a></>}
            {task==="repair"&&<><a href={routeHref("/repairs")}>Start a service request<ChevronRight size={16}/></a><a href={routeHref("/account")}>My account & repairs<ChevronRight size={16}/></a><a href={routeHref("/parts")}>Find replacement parts<ChevronRight size={16}/></a></>}
            {task==="parts"&&<><a href={routeHref("/parts")}>Equipment & model selector<ChevronRight size={16}/></a><a href={routeHref("/products")}>Browse products<ChevronRight size={16}/></a></>}
            {task==="business"&&<><a href={routeHref("/commercial?mode=quote")}>Request a quotation<ChevronRight size={16}/></a><a href={routeHref("/commercial")}>Business accounts & projects<ChevronRight size={16}/></a></>}
            {task==="project"&&<><a href={routeHref("/project-studio")}>Visual project calculator<ChevronRight size={16}/></a><a href={routeHref("/assistant")}>Guided project workspace<ChevronRight size={16}/></a></>}
          </div>}
        </div>
      </aside>
    </div>
    <div className="sc-adaptive__quick">
      <span>Just browse</span><a href={routeHref("/equipment")}>Equipment workspace<ChevronRight size={15}/></a>{enabled.filter(t=>t.id!=="project").map(t=><a key={t.id} href={routeHref(branchAwareHref(t.href,branch))}>{t.id==="shop"?"All products":t.id==="rent"?"All rentals":t.id==="repair"?"Repair services":t.id==="business"?"Commercial":t.label}<ChevronRight size={15}/></a>)}
      <a href={routeHref("/project-studio")}>Project calculator<ChevronRight size={15}/></a>
    </div>
  </section>;
}
