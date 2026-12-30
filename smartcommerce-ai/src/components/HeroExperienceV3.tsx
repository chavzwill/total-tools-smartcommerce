import { ArrowRight, BriefcaseBusiness, Camera, ChevronRight, ClipboardList, HardHat, PackageSearch, Search, ShoppingBag, Sparkles, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getProducts } from "../data/products";
import { getRentals } from "../data/rentals";
import { getCommerceDataMode } from "../data/providerMode";
import { referenceFitmentCatalog } from "../data/partsReferenceCatalog";
import { buildPartsFitmentIndex } from "../lib/partsFitment";
import { buildEquipmentFamilies, equipmentFamiliesMatching, equipmentHref } from "../lib/equipmentWorkspace";
import explodedPreview from "../assets/editorial/chainsaw-exploded-preview.webp";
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

const meta:Record<CustomerTask,{title:string;action:string;secondary:string}> = {
  shop:{title:"Find products, materials and equipment",action:"Search",secondary:"Browse all products"},
  rent:{title:"Find equipment for your dates",action:"Find rentals",secondary:"Browse rental fleet"},
  repair:{title:"Tell us what needs attention",action:"Continue",secondary:"My repairs and account"},
  parts:{title:"Find by model or part number",action:"Find parts",secondary:"Open parts catalogue"},
  business:{title:"Request a commercial quotation",action:"Prepare request",secondary:"Open business accounts"},
  project:{title:"Describe the job you want to complete",action:"Build my plan",secondary:"Open project calculator"},
};
const machineMode = {shop:"buy",rent:"rent",repair:"repair",parts:"parts"} as const;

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
  const equipmentTask=task==="shop"||task==="rent"||task==="repair"||task==="parts";
  const equipmentMatches=equipmentFamiliesMatching(equipment,task==="repair"?[fields.equipment,fields.model].filter(Boolean).join(" "):fields.query||"")
    .sort((a,b)=>Number(Boolean(b.models.length))-Number(Boolean(a.models.length))||Number(Boolean(b.image))-Number(Boolean(a.image))||b.products.length-a.products.length).slice(0,4);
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
    <div className="sc-adaptive__intro">
      <header className="sc-adaptive__heading">
        <h1 id="adaptive-title">What are you working on?</h1>
        <a className="sc-adaptive__help" href={routeHref("/assistant"+(fields.query?"?prompt="+encodeURIComponent(fields.query):""))}><Sparkles size={20} aria-hidden="true"/> Ask SmartCommerce <ArrowRight size={16}/></a>
      </header>
      <nav className="sc-adaptive__modes" aria-label="Choose what you want to do">
        {enabled.map(({id,label,Icon})=><button type="button" key={id} aria-pressed={task===id} onClick={()=>{setTask(id);setError("");}}><Icon size={20} aria-hidden="true"/>{label}</button>)}
      </nav>
      <section className="sc-adaptive__task" aria-label={current.label+" workspace"}>
        <form onSubmit={event=>{event.preventDefault();const problem=entryError(task,fields);if(problem){setError(problem);return;}const next=serviceEntryHref(task,fields,branch);if(next)go(next);}}>
          {(task==="shop"||task==="rent"||task==="parts")&&<div className="sc-adaptive__search-row">
            <label className="sc-adaptive__query"><span className="sc-adaptive__sr">{settings.title}</span><div><Search size={23} aria-hidden="true"/><input value={fields.query||""} onChange={e=>update({query:e.target.value})} placeholder={task==="shop"?"Find a product, material, model or SKU":task==="rent"?"Find equipment to rent":"Search model or OEM part number"} maxLength={task==="shop"?500:task==="rent"?200:300}/></div></label>
            {(task==="shop"||task==="parts")&&<button type="button" className="sc-adaptive__photo" aria-label="Search with a photo" title="Search with a photo" onClick={()=>photo.current?.click()}><Camera size={22} aria-hidden="true"/></button>}
            <button type="submit" className="sc-adaptive__primary">{settings.action}<ArrowRight size={20} aria-hidden="true"/></button>
          </div>}
          {task!=="shop"&&task!=="rent"&&task!=="parts"&&<h2 className="sc-adaptive__form-title">{settings.title}</h2>}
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
          {task!=="shop"&&task!=="rent"&&task!=="parts"&&<button type="submit" className="sc-adaptive__primary sc-adaptive__submit">{settings.action}<ArrowRight size={20} aria-hidden="true"/></button>}
          <input type="file" hidden ref={photo} accept="image/*" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file){stageCommercePhoto(file);go("/product-match?source=upload");}}}/>
        </form>
        <div className="sc-adaptive__directs">
          <a href={routeHref(task==="repair"?"/account":task==="project"?"/project-studio":branchAwareHref(current.href,branch))}>{settings.secondary}<ChevronRight size={15}/></a>
          {task==="rent"&&<a href={routeHref("/account")}>My rentals<ChevronRight size={15}/></a>}
          {task==="repair"&&<a href={routeHref("/repairs")}>Start a repair request<ChevronRight size={15}/></a>}
        </div>
      </section>
    </div>
    {equipmentTask&&<section className="sc-machine-launch" aria-labelledby="sc-machine-launch-title">
      <div className="sc-machine-launch__head"><h2 id="sc-machine-launch-title">{fields.query||fields.equipment?"Matching equipment":"Discover equipment"}</h2><a href={routeHref(equipmentHref({family:""},machineMode[task]))}>View all equipment <ArrowRight size={17}/></a></div>
      {equipmentMatches.length?<div className="sc-machine-launch__grid">{equipmentMatches.map(f=><a href={routeHref(equipmentHref({family:f.name},machineMode[task]))} key={f.name}>
        <div className="sc-machine-launch__visual">{f.image?<img src={f.image} alt="" />:getCommerceDataMode()==="preview"&&f.name.toLowerCase()==="chainsaws"?<img src={explodedPreview} alt="Illustrative chainsaw"/>:<PackageSearch size={48} strokeWidth={1.25}/>}</div><div className="sc-machine-launch__label"><strong>{f.name}</strong><ChevronRight size={19}/></div>
      </a>)}</div>:<p className="sc-adaptive__empty">No matching equipment in the current catalogue. <a href={routeHref("/equipment")}>Explore all equipment</a></p>}
    </section>}
  </section>;
}
