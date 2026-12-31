import { ArrowRight, ArrowUpRight, BatteryCharging, BriefcaseBusiness, Camera, Compass, Droplets, Grid2X2, HardHat, MapPin, Plus, Search, ShoppingBag, SlidersHorizontal, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import spatialHome from "../assets/editorial/spatial-home.webp";
import { storefrontRouteEnabled, offersService } from "../lib/storefrontServices";
import { go, routeHref } from "../lib/router";
import { commerceIntentHref, composeProjectPrompt, emptyProjectBrief, normalizeProjectBrief, PROJECT_BRIEF_KEY, stageCommercePhoto, type ProjectBrief } from "../lib/commerceIntent";
import { estimateProject, studioBrief, type ProjectZone, type StudioInputs } from "../lib/projectStudio";
import { branchAwareHref, getShoppingBranch, isShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, type ShoppingBranch } from "../lib/shoppingBranch";
import "../styles/intent-workspace.css";
import "../styles/spatial-studio.css";

const zones = [
  { id:"water", title:"Water supply", short:"Water", detail:"Estimate your own storage needs.", Icon:Droplets, x:87,y:48, query:"water tank", fields:[{key:"daily",label:"Daily demand",unit:"L",placeholder:"e.g. 350"},{key:"days",label:"Days of supply",unit:"days",placeholder:"e.g. 3"}] },
  { id:"floor", title:"Flooring & finishes", short:"Floors", detail:"Calculate the area you need to cover.", Icon:Grid2X2, x:63,y:55, query:"flooring", fields:[{key:"length",label:"Room length",unit:"m",placeholder:"e.g. 4.5"},{key:"width",label:"Room width",unit:"m",placeholder:"e.g. 3.2"},{key:"waste",label:"Extra allowance",unit:"%",placeholder:"Optional"}] },
  { id:"power", title:"Backup power", short:"Power", detail:"Explore your energy demand.", Icon:BatteryCharging, x:36,y:13, query:"generator", fields:[{key:"watts",label:"Total load",unit:"W",placeholder:"e.g. 500"},{key:"hours",label:"Run time",unit:"h",placeholder:"e.g. 4"}] },
  { id:"workshop", title:"Tools & machinery", short:"Tools", detail:"Plan a job or identify equipment requirements.", Icon:Wrench, x:75,y:17, query:"power tools", fields:[] },
] as const;

const destinations = [
  { label:"Catalogue", href:"/products", Icon:ShoppingBag },
  { label:"Rent equipment", href:"/rentals", Icon:HardHat },
  { label:"Repair & service", href:"/repairs", Icon:Wrench },
  { label:"Commercial", href:"/commercial", Icon:BriefcaseBusiness },
  { label:"Find a part", href:"/parts", Icon:SlidersHorizontal },
] as const;

function readBrief() {
  try { return normalizeProjectBrief(JSON.parse(localStorage.getItem(PROJECT_BRIEF_KEY) || "null")); }
  catch { return undefined; }
}

export default function SpatialProjectStudio() {
  const [zone,setZone]=useState<ProjectZone>("water");
  const [values,setValues]=useState<Partial<Record<ProjectZone,StudioInputs>>>({});
  const [briefs,setBriefs]=useState<Partial<Record<ProjectZone,ProjectBrief>>>({});
  const brief=briefs[zone]||emptyProjectBrief;
  const [saved,setSaved]=useState<ProjectBrief|undefined>(readBrief);
  const [status,setStatus]=useState("");
  const [branch,setBranch]=useState<ShoppingBranch>(()=>getShoppingBranch());
  const [query,setQuery]=useState("");
  const [details,setDetails]=useState(false);
  const photo=useRef<HTMLInputElement>(null);
  const panel=useRef<HTMLElement>(null);
  const active=zones.find(item=>item.id===zone);
  const inputs=values[zone]||{};
  const estimate=estimateProject(zone,inputs);
  const prepared=studioBrief(zone,brief,inputs);
  const update=(patch:Partial<ProjectBrief>)=>{setBriefs(current=>({...current,[zone]:{...(current[zone]||emptyProjectBrief),...patch}}));setStatus("");};

  useEffect(()=>{
    const sync=(event:Event)=>{const b=(event as CustomEvent<{branch?:unknown}>).detail?.branch;if(isShoppingBranch(b))setBranch(b);};
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT,sync);
    return ()=>window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT,sync);
  },[]);

  function choose(next:ProjectZone, scroll=false) {
    if(next!==zone){setZone(next);setDetails(false);setStatus("");}
    if(scroll && window.matchMedia("(max-width: 800px)").matches) requestAnimationFrame(()=>panel.current?.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"start"}));
  }
  function save() {
    const value=normalizeProjectBrief(prepared);
    if(!value)return;
    try {localStorage.setItem(PROJECT_BRIEF_KEY,JSON.stringify(value));setSaved(value);setStatus("Saved on this device.");}
    catch {setStatus("Your browser could not save the project.");}
  }
  function remove() {
    try {localStorage.removeItem(PROJECT_BRIEF_KEY);setSaved(undefined);setStatus("Saved project removed.");}
    catch {setStatus("Your browser could not remove the project.");}
  }

  return <section className="sc-spatial" aria-labelledby="spatial-title">
    <div className="sc-spatial__intro">
      <div>
        <div className="sc-spatial__section-label"><Compass size={17} aria-hidden="true"/> SmartCommerce Project Studio</div>
        <h1 id="spatial-title">Start with the space.</h1>
        <p>See the job. Work out what you need. Shop when you're ready.</p>
      </div>
      <form className="sc-spatial__search" onSubmit={event=>{event.preventDefault();go(commerceIntentHref("catalogue",query,branch));}}>
        <label htmlFor="spatial-search">Know exactly what you're looking for?</label>
        <div><Search size={20} aria-hidden="true"/><input id="spatial-search" placeholder="Product, model or part number" value={query} onChange={e=>setQuery(e.target.value)} maxLength={500}/><button type="submit" aria-label="Search catalogue"><ArrowRight size={21}/></button></div>
      </form>
    </div>

    <div className="sc-spatial__studio">
      <aside className="sc-spatial__rail">
        <h2>Project areas</h2>
        <div className="sc-spatial__zone-options" role="group" aria-label="Choose a project area">
          {zones.map(({id,title,short,Icon})=><button type="button" key={id} aria-pressed={zone===id} onClick={()=>choose(id,true)}><Icon size={22} aria-hidden="true"/><span className="desktop-label">{title}</span><span className="mobile-label">{short}</span><ArrowRight className="zone-arrow" size={16} aria-hidden="true"/></button>)}
          <button type="button" aria-pressed={zone==="custom"} onClick={()=>choose("custom",true)}><Plus size={22} aria-hidden="true"/><span className="desktop-label">Something else</span><span className="mobile-label">Other</span><ArrowRight className="zone-arrow" size={16} aria-hidden="true"/></button>
        </div>
        <div className="sc-spatial__saved">
          <h3>Your project</h3>
          {saved?<><strong>{saved.task}</strong><div><button type="button" onClick={()=>{setZone("custom");setBriefs(current=>({...current,custom:saved}));setDetails(true);setStatus("Saved project restored.");}}>Resume</button><button type="button" onClick={remove}>Remove</button></div></>:<p>Save a brief to continue on this device.</p>}
        </div>
      </aside>
      <div className="sc-spatial__scene">
        <div className="sc-spatial__scene-head"><span><MapPin size={16} aria-hidden="true"/> Illustrative property</span><span>Choose an area to explore</span></div>
        <div className="sc-spatial__property">
          <img src={spatialHome} alt="Architectural cutaway of an illustrative Caribbean home with a water tank, flooring, solar panels and workshop." width="1448" height="1086" fetchPriority="high"/>
          {zones.map(({id,short,x,y,Icon})=><button type="button" key={id} style={{left:`${x}%`,top:`${y}%`}} className="sc-spatial__hotspot" aria-label={`Explore ${short.toLowerCase()}`} aria-pressed={zone===id} onClick={()=>choose(id,true)}><Icon size={18} aria-hidden="true"/><span>{short}</span></button>)}
        </div>
        <div className="sc-spatial__scene-foot">
          <span><strong>{active?.title||"Your own project"}</strong><span>{active?.detail||"Describe the job without choosing a space."}</span></span>
          <button type="button" onClick={()=>photo.current?.click()}><Camera size={20} aria-hidden="true"/> Identify from a photo</button>
          <input ref={photo} hidden type="file" accept="image/*" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file){stageCommercePhoto(file);go("/product-match?source=upload");}}}/>
        </div>
      </div>

      <aside className="sc-spatial__inspector" ref={panel} aria-labelledby="studio-inspector-title">
        <div className="sc-spatial__inspector-head">
          <span>Project requirements</span>
          <h2 id="studio-inspector-title">{active?.title||"Your own project"}</h2>
        </div>
        <form onSubmit={event=>{event.preventDefault();go(commerceIntentHref("guided",composeProjectPrompt(prepared),branch));}}>
          {active?.fields.length? <div className="sc-spatial__measurements">
            {active.fields.map(field=><label key={field.key}>{field.label}<div><input inputMode="decimal" value={inputs[field.key]||""} placeholder={field.placeholder} onChange={e=>{setValues(old=>({...old,[zone]:{...old[zone],[field.key]:e.target.value.slice(0,15)}}));setStatus("");}}/><span>{field.unit}</span></div></label>)}
          </div>:null}
          {active?.fields.length ? <div className="sc-spatial__estimate" role="status" aria-live="polite">
            <span>{estimate?.label||"Planning estimate"}</span>
            <strong>{estimate?<>{new Intl.NumberFormat("en-JM",{maximumFractionDigits:2}).format(estimate.value)} <small>{estimate.unit}</small></>:<>— <small>{zone==="water"?"L":zone==="floor"?"m²":"kWh"}</small></>}</strong>
            <p>{estimate?.basis||"Enter your own valid measurements to calculate."}</p>
            {estimate&&<small>{estimate.detail}</small>}
          </div>:null}
          <label className="sc-spatial__notes">Describe your project<textarea value={brief.task} onChange={e=>update({task:e.target.value})} placeholder={zone==="custom"?"What do you want to build or fix?":zone==="workshop"?"Equipment model, job or fault (optional)":"Add context (optional)"} rows={zone==="custom"||zone==="workshop"?4:2} maxLength={1200} required={zone==="custom"}/></label>
          <button type="button" className="sc-spatial__details" aria-expanded={details} aria-controls="spatial-extra" onClick={()=>setDetails(!details)}><SlidersHorizontal size={17} aria-hidden="true"/> Budget, timing & preferences <span>{details?"−":"+"}</span></button>
          {details&&<div id="spatial-extra" className="sc-spatial__extra">
            <label>Budget (JMD)<input inputMode="decimal" value={brief.budget} onChange={e=>update({budget:e.target.value})} maxLength={60}/></label>
            <label>When?<select value={brief.timing} onChange={e=>update({timing:e.target.value})}>{["Flexible","Today","This week","Later"].map(t=><option key={t}>{t}</option>)}</select></label>
            <label>Preference<select value={brief.goal} onChange={e=>update({goal:e.target.value})}>{["Explore options","Buy",...(offersService("rentals")?["Rent"]:[]),...(offersService("repairs")?["Repair"]:[]),"Quote"].map(t=><option key={t}>{t}</option>)}</select></label>
            <label>Additional details<input value={brief.dimensions} onChange={e=>update({dimensions:e.target.value})} maxLength={120}/></label>
          </div>}
          <button type="submit" className="sc-spatial__continue" disabled={!prepared.task.trim()}>Continue to project plan <ArrowRight size={21} aria-hidden="true"/></button>
          {active&&<a className="sc-spatial__browse" href={routeHref(commerceIntentHref("catalogue",active.query,branch))}>Browse related products <ArrowUpRight size={16} aria-hidden="true"/></a>}
          <button type="button" className="sc-spatial__save" disabled={!prepared.task.trim()} onClick={save}>Save project on this device</button>
          <span className="sc-spatial__status" role="status">{status}</span>
        </form>
      </aside>
    </div>

    <nav className="sc-spatial__destinations" aria-label="Shop and service destinations">
      <span>Go straight to</span>
      {destinations.filter(item=>storefrontRouteEnabled(item.href)).map(({label,href,Icon})=><a key={href} href={routeHref(branchAwareHref(href,branch))}><Icon size={20} aria-hidden="true"/>{label}<ArrowUpRight size={15} aria-hidden="true"/></a>)}
    </nav>
  </section>;
}
