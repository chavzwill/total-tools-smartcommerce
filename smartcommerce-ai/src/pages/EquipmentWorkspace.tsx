import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, ChevronRight, CircleHelp, ExternalLink, HardHat, MapPin, PackageSearch, Search, Send, ShoppingBag, Sparkles, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createApiClient } from "../apiClient";
import { getProducts } from "../data/products";
import { getRentals } from "../data/rentals";
import { getCommerceDataMode } from "../data/providerMode";
import explodedPreview from "../assets/editorial/chainsaw-exploded-preview.webp";
import { approvedEquipmentDiagrams } from "../data/equipmentDiagrams";
import { referenceFitmentCatalog } from "../data/partsReferenceCatalog";
import { getAdvisorResponse } from "../lib/advisor";
import { loadBranchCatalogue } from "../lib/branchCatalogue";
import { buildPartsFitmentIndex, getAssemblies, type EquipmentModelFitment, type FitmentPart } from "../lib/partsFitment";
import { buildEquipmentFamilies, equipmentFamiliesMatching, equipmentHref, exactModelForProduct, exactRentalMatches, relatedRentalSearch, rentalDateRecord, machineAssistantPrompt, machineRepairHref, type EquipmentMode } from "../lib/equipmentWorkspace";
import { getRoute, go, routeHref } from "../lib/router";
import { getShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, setShoppingBranch, isShoppingBranch } from "../lib/shoppingBranch";
import { offersService } from "../lib/storefrontServices";
import { entryError } from "../lib/serviceEntry";
import type { Branch, InventoryAvailability } from "../platform";
import type { Product, RentalItem } from "../types";
import { company } from "../styles/theme";
import "../styles/equipment-workspace.css";

const api=createApiClient();
const modes=[{id:"buy",label:"Purchase",Icon:ShoppingBag},{id:"rent",label:"Rent",Icon:HardHat},{id:"parts",label:"Parts",Icon:PackageSearch},{id:"repair",label:"Repair",Icon:Wrench}] as const;
const modeAllowed=(mode:EquipmentMode)=>mode==="rent"?offersService("rentals"):mode==="repair"?offersService("repairs"):true;
const fmt=(price:number,currency="JMD")=>new Intl.NumberFormat("en-JM",{style:"currency",currency}).format(price);
const partKey=(p:FitmentPart)=>p.assembly+"::"+p.partNumber;
const modelName=(m:EquipmentModelFitment)=>[m.brand,m.model,m.variant].filter(Boolean).join(" · ");
const safeRecord=(r:InventoryAvailability)=>r.metadata?.liveVerified!==false&&r.metadata?.source!=="preview_catalogue"&&r.status!=="unknown";
type BranchStock={name:string;status:string;quantity?:number;selectable:boolean};
function BranchAvailability({productId,connected}:{productId:string;connected:boolean}){
  const [state,setState]=useState<{id:string;loading:boolean;rows:BranchStock[];error?:string}>({id:"",loading:false,rows:[]});
  useEffect(()=>{
    if(!connected)return;
    let alive=true;
    setState({id:productId,loading:true,rows:[]});
    void (async()=>{
      try{
        const branches=await api.get<Branch[]>("/platform/branches");
        if(!branches.success)throw Error("Branch lookup unavailable.");
        const active=branches.data.filter(b=>b.active);
        const rows:BranchStock[]=[];
        // Bound inventory requests; validate the exact product and branch before showing a status.
        for(let i=0;i<active.length;i+=4){
          rows.push(...await Promise.all(active.slice(i,i+4).map(async b=>{
            const bid=String(b.id);
            const result=await api.get<InventoryAvailability[]>(`/platform/inventory/availability?productId=${encodeURIComponent(productId)}&branchId=${encodeURIComponent(bid)}&quantity=1`);
            const matches=result.success?result.data.filter(r=>String(r.productId)===productId&&String(r.branchId)===bid&&safeRecord(r)):[];
            const record=matches.length===1?matches[0]:undefined;
            return {name:b.name,status:record?record.status.replace(/_/g," "):"Not confirmed",quantity:record&&typeof record.quantityAvailable==="number"&&Number.isFinite(record.quantityAvailable)&&record.quantityAvailable>=0?record.quantityAvailable:undefined,selectable:isShoppingBranch(b.name)};
          })));
          if(!alive)return;
        }
        if(alive)setState({id:productId,loading:false,rows});
      }catch{if(alive)setState({id:productId,loading:false,rows:[],error:"Live branch stock could not be retrieved."});}
    })();
    return()=>{alive=false;};
  },[productId,connected]);
  if(!connected)return <div className="eq-branches"><h3><MapPin size={18}/> Locations</h3>{company.branches.map(b=><div key={b.name}><strong>{b.name}</strong><span>Live stock not connected</span></div>)}</div>;
  return <div className="eq-branches" aria-live="polite"><h3><MapPin size={18}/> Stock by location</h3>{state.id!==productId||state.loading?<p>Checking provider locations…</p>:state.error?<p>{state.error}</p>:state.rows.length?state.rows.map(row=><div key={row.name}><strong>{row.name}</strong><span>{row.status}{row.quantity!==undefined?` · ${row.quantity}`:""}</span>{row.selectable&&<button type="button" onClick={()=>{if(isShoppingBranch(row.name))setShoppingBranch(row.name);}}>Select</button>}</div>):<p>No locations returned by provider.</p>}</div>;
}
function RentalDateCheck({rental,start,end,connected}:{rental:RentalItem;start:string;end:string;connected:boolean}){
  const scope=[rental.id,rental.productId||"",rental.branchId||"",start,end].join("|");
  const [result,setResult]=useState<{scope:string;message:string;loading?:boolean}>({scope:"",message:""});
  const request=useRef(0);
  useEffect(()=>()=>{request.current++;},[scope]);
  const ready=Boolean(start&&end&&!entryError("rent",{start,end}));
  async function check(){
    if(!ready||!connected||!rental.branchId)return;
    const id=++request.current;
    setResult({scope,message:"Checking these dates…",loading:true});
    try{
      const params=new URLSearchParams({rentalAssetId:rental.id,branchId:rental.branchId,startDate:start,endDate:end,quantity:"1"});
      if(rental.productId)params.set("productId",rental.productId);
      const response=await api.get<InventoryAvailability[]>("/platform/rentals/availability?"+params);
      if(id!==request.current)return;
      const record=response.success?rentalDateRecord(response.data,rental):undefined;
      setResult({scope,message:record?`Provider date check: ${record.status.replace(/_/g," ")}. Reservation still requires confirmation.`:"Date availability not confirmed by provider."});
    }catch{if(id===request.current)setResult({scope,message:"Date availability could not be checked."});}
  }
  if(!connected)return <small>Dates require live provider verification</small>;
  if(!rental.branchId)return <small>Provider location not identified; dates require confirmation.</small>;
  return <div className="eq-date-check"><button type="button" disabled={!ready||(result.scope===scope&&result.loading)} onClick={()=>void check()}>{result.scope===scope&&result.loading?"Checking…":"Check selected dates"}</button>{result.scope===scope&&result.message&&<small role="status">{result.message}</small>}</div>;
}
function PartExplorer({model,assembly,setAssembly,part,setPart,repair}:{model:EquipmentModelFitment;assembly:string;setAssembly:(s:string)=>void;part:FitmentPart|undefined;setPart:(p:FitmentPart|undefined)=>void;repair:boolean}){
  const assemblies=getAssemblies(model);
  const revealed=useRef<HTMLDivElement>(null);
  const chooseAssembly=(name:string)=>{
    setAssembly(name);setPart(undefined);
    if(name)window.requestAnimationFrame(()=>{
      const node=revealed.current;
      if(node&&node.getBoundingClientRect().top>window.innerHeight-145)node.scrollIntoView({block:"nearest",behavior:"auto"});
    });
  };
  const visible=model.parts.filter(p=>!assembly||p.assembly===assembly);
  const source=assembly?visible.find(p=>p.source)?.source:undefined;
  const approved=approvedEquipmentDiagrams.find(d=>d.modelKey===model.key);
  const illustrative=!approved&&getCommerceDataMode()==="preview"&&model.equipmentType.toLowerCase()==="chainsaws";
  const diagramImage=approved?.image||(illustrative?explodedPreview:undefined);
  // Preview pins correspond to visibly illustrated generic systems only, not exact part locations.
  const pins=(approved?.hotspots||(illustrative?[
    {assembly:"Chain Brake",x:23,y:43},{assembly:"Ignition System",x:43,y:48},
    {assembly:"Cylinder",x:54,y:36},{assembly:"Tank Housing",x:65,y:62},
    {assembly:"Rewind Starter",x:80,y:52},
  ]:[])).filter(p=>assemblies.some(a=>a.name===p.assembly)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100);
  return <div className="eq-explorer">
    <div className="eq-explorer-head"><div><h3>{repair?"Where is the problem?":"Explore machine assemblies"}</h3><p>Choose the area, then identify the component. Only mapped parts are shown.</p></div><span>{assemblies.length} assemblies</span></div>
    {diagramImage&&<figure className="eq-diagram"><div className="eq-diagram-visual"><img src={diagramImage} alt={illustrative?"Illustrative exploded chainsaw with separated major component groups":modelName(model)+" approved assembly diagram"}/>{pins.map((pin,i)=><button type="button" key={pin.assembly} className="eq-hotspot" style={{left:pin.x+"%",top:pin.y+"%"}} aria-label={"Explore "+pin.assembly} aria-pressed={assembly===pin.assembly} onClick={()=>chooseAssembly(pin.assembly)}><span>{i+1}</span><span className="eq-hotspot-label">{pin.assembly}</span></button>)}</div><figcaption>{illustrative?"Illustrative chainsaw, not an exact model or service diagram. Select an area to inspect the governed assembly below.":<a href={approved?.sourceUrl} target="_blank" rel="noreferrer">{approved?.sourceTitle}</a>}</figcaption></figure>}

    {source&&<a className="eq-source" href={source.url} target="_blank" rel="noreferrer">Open reference diagram for {assembly}<ExternalLink size={15}/></a>}
    {assembly?<div className="eq-part-list" ref={revealed} aria-live="polite"><h3>{assembly}</h3>{visible.map(p=><button key={partKey(p)} type="button" aria-pressed={part&&partKey(part)===partKey(p)} onClick={()=>setPart(p)}><span><strong>{p.name}</strong><small>OEM {p.partNumber}{p.reference?` · Diagram ref ${p.reference}`:""}</small></span><span>{p.product?"Catalogue match":"Reference only"}</span><ChevronRight size={16}/></button>)}</div>:<p className="eq-note">Select an assembly to reveal its mapped components and reference diagram.</p>}
    {part&&<section className="eq-selected-part" aria-live="polite"><div><span>Selected component</span><h3>{part.name}</h3><p>OEM {part.partNumber}</p></div>{part.product?<a href={routeHref("/product/"+encodeURIComponent(part.product.id))}>View part and stock <ArrowRight size={16}/></a>:<p>Reference only. Exact provider product, price and stock have not been verified.</p>}</section>}
    <div className="eq-assemblies" aria-label="Machine assemblies">{assemblies.map(a=><button key={a.name} type="button" aria-pressed={assembly===a.name} onClick={()=>chooseAssembly(assembly===a.name?"":a.name)}><span className="eq-assembly-index">{pins.some(p=>p.assembly===a.name)?pins.findIndex(p=>p.assembly===a.name)+1:<PackageSearch size={17}/>}</span><span><strong>{a.name}</strong><small>{a.count} mapped {a.count===1?"part":"parts"}</small></span><ChevronRight size={18}/></button>)}</div>
  </div>;
}
function ContextAssistant({machine,mode,assembly,part,connected}:{machine:string;mode:EquipmentMode;assembly:string;part?:FitmentPart;connected:boolean}){
  const [question,setQuestion]=useState("");
  const [reply,setReply]=useState("");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const token=useRef(0);
  useEffect(()=>{token.current++;setLoading(false);setReply("");setError("");},[machine,mode,assembly,part?.partNumber]);
  async function ask(){
    if(!question.trim()||loading)return;
    if(!connected){setError("The live adviser is not connected in this design preview. The machine selection stays in place.");return;}
    const id=++token.current;setError("");setLoading(true);setReply("");
    try{
      const result=await getAdvisorResponse(machineAssistantPrompt(machine,mode,assembly,question,part?.name,part?.partNumber));
      if(id!==token.current)return;
      if(result.success)setReply(result.data.summary);
      else setError(result.error.message||"The adviser is unavailable.");
    }catch{if(id===token.current)setError("The adviser could not be reached.");}
    finally{if(id===token.current)setLoading(false);}
  }
  return <aside className="eq-assistant"><div className="eq-assistant-title"><div className="eq-ai-icon"><Sparkles size={21}/></div><div><h2>SmartCommerce AI</h2><p>Helping with {machine}</p></div></div><div className="eq-assistant-context"><span>{mode==="buy"?"Purchase":mode==="rent"?"Rental":mode==="repair"?"Repair":"Parts"}</span>{assembly&&<span>{assembly}</span>}{part&&<span>{part.name} · {part.partNumber}</span>}</div><form onSubmit={e=>{e.preventDefault();void ask();}}><label htmlFor="machine-question">Ask about this machine</label><textarea id="machine-question" rows={3} maxLength={500} value={question} onChange={e=>setQuestion(e.target.value)} placeholder={mode==="repair"?"Describe a symptom…":mode==="parts"?"Which part should I check?":"Ask about suitability, specifications or availability…"}/><button type="submit" disabled={!question.trim()||loading}>{loading?"Checking…":"Ask AI"}<Send size={16}/></button></form>{error&&<p role="status" className="eq-note">{error}</p>}{reply&&<p className="eq-ai-reply" role="status">{reply}</p>}<a href={routeHref("/assistant?prompt="+encodeURIComponent(machineAssistantPrompt(machine,mode,assembly,question||"Help me decide what to do next",part?.name,part?.partNumber)))}>Open full assistant <ArrowRight size={15}/></a><p className="eq-note">You choose. No orders or service requests are submitted by this panel.</p></aside>;
}
export default function EquipmentWorkspace(){
  const initial=getRoute().query;
  const connected=getCommerceDataMode()==="connected";
  const [products,setProducts]=useState<Product[]>(()=>connected?[]:getProducts());
  const [rentals,setRentals]=useState<RentalItem[]>(()=>offersService("rentals")?[...getRentals()]:[]);
  const [load,setLoad]=useState(connected?"loading":"ready");
  const [familyName,setFamilyName]=useState(initial.get("family")||"");
  const [productId,setProductId]=useState(initial.get("product")||"");
  const [modelKey,setModelKey]=useState(initial.get("model")||"");
  const [rentalId,setRentalId]=useState(initial.get("asset")||"");
  const [mode,setMode]=useState<EquipmentMode>(()=>{const v=initial.get("mode") as EquipmentMode;return modes.some(m=>m.id===v)&&modeAllowed(v)?v:"buy";});
  const [query,setQuery]=useState(initial.get("q")||"");
  const [assembly,setAssembly]=useState("");
  const [part,setPart]=useState<FitmentPart>();
  const [issue,setIssue]=useState("");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [fulfilment,setFulfilment]=useState("");
  const [branch,setBranch]=useState(getShoppingBranch);
  const [dateError,setDateError]=useState("");
  useEffect(()=>{
    let alive=true;
    if(connected)void loadBranchCatalogue("Online").then(r=>{if(alive){setProducts(r.success?r.data.products:[]);setLoad(r.success?"ready":"error");}}).catch(()=>{if(alive)setLoad("error");});
    const syncRentals=()=>{if(offersService("rentals"))setRentals([...getRentals()]);};
    const syncBranch=()=>setBranch(getShoppingBranch());
    window.addEventListener("smartcommerce:rentals-changed",syncRentals);
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT,syncBranch);
    return()=>{alive=false;window.removeEventListener("smartcommerce:rentals-changed",syncRentals);window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT,syncBranch);};
  },[connected]);
  const index=useMemo(()=>buildPartsFitmentIndex(products,referenceFitmentCatalog),[products]);
  const families=useMemo(()=>buildEquipmentFamilies(products,rentals,index.models),[products,rentals,index]);
  const selectedProduct=products.find(p=>p.id===productId);
  const selectedRental=rentals.find(r=>r.id===rentalId);
  const family=families.find(f=>f.products.some(p=>p.id===productId)||f.models.some(m=>m.key===modelKey)||f.rentals.some(r=>r.id===rentalId))||families.find(f=>f.name===familyName);
  const selectedModel=index.models.find(m=>m.key===modelKey)||exactModelForProduct(index.models,productId)||(!productId&&!rentalId&&family?.models.length===1&&family.products.length===0?family.models[0]:undefined);
  const machine=selectedModel?modelName(selectedModel):selectedProduct?.name||selectedRental?.name||family?.name||"Equipment";
  const visual=selectedProduct?.image||selectedModel?.machineProducts[0]?.image||selectedRental?.image||family?.image;
  const matches=equipmentFamiliesMatching(families,query);
  const exactRentals=exactRentalMatches(rentals,selectedProduct?.id);
  const related=family?relatedRentalSearch(rentals,family.name):[];
  const rentalOptions=selectedRental?[selectedRental]:exactRentals.length?exactRentals:[...new Map([...(family?.rentals||[]),...related].map(r=>[r.id,r])).values()];
  const purchaseModels=family?.products.filter(p=>p.purchasable!==false)||[];
  // Direct entry to a reference-only family should show its useful interaction, not an empty sales page.
  useEffect(()=>{if(!initial.has("mode")&&selectedModel&&!selectedProduct&&!family?.products.length)setMode("parts");},[selectedModel?.key]);
  useEffect(()=>{
    const syncRoute=()=>{const r=getRoute();if(r.path!=="/equipment")return;setFamilyName(r.query.get("family")||"");setProductId(r.query.get("product")||"");setModelKey(r.query.get("model")||"");setRentalId(r.query.get("asset")||"");setQuery(r.query.get("q")||"");const m=r.query.get("mode") as EquipmentMode;setMode(modes.some(v=>v.id===m)&&modeAllowed(m)?m:"buy");setAssembly("");setPart(undefined);setIssue("");};
    window.addEventListener("hashchange",syncRoute);return()=>window.removeEventListener("hashchange",syncRoute);
  },[]);
  const resetSpecific=()=>{setAssembly("");setPart(undefined);setIssue("");setDateError("");};
  function selectFamily(name:string){setFamilyName(name);setProductId("");setModelKey("");setRentalId("");resetSpecific();const f=families.find(f=>f.name===name);if(f?.models.length&&!f.products.length)setMode("parts");else if(f?.rentals.length&&!f.products.length&&offersService("rentals"))setMode("rent");}
  function selectProduct(p:Product){setProductId(p.id);setModelKey("");setRentalId("");resetSpecific();}
  function selectModel(m:EquipmentModelFitment){setProductId(m.machineProducts.length===1?m.machineProducts[0].id:"");setModelKey(m.key);setRentalId("");resetSpecific();}
  function selectRental(r:RentalItem){setRentalId(r.id);setProductId(r.productId||"");setModelKey("");resetSpecific();}
  useEffect(()=>{
    const href=equipmentHref({family:family?.name||familyName,productId,modelKey,rentalId},mode);
    const [path,q=""]=href.split("?");
    const params=new URLSearchParams(q);if(query&&!family)params.set("q",query);
    window.history.replaceState(null,"",window.location.pathname+window.location.search+"#"+path+(params.size?"?"+params:""));
  },[family?.name,familyName,productId,modelKey,rentalId,mode,query]);
  if(!family)return <div className="eq-workspace"><header className="eq-directory-head"><div><a className="eq-back" href={routeHref("/")}><ArrowLeft size={16}/> Home</a><h1>Find your equipment.</h1><p>Choose a machine to see purchase options, parts{offersService("rentals")?", rentals":""}{offersService("repairs")?" and repairs":""}.</p></div><div className="eq-directory-search"><Search size={22}/><input aria-label="Search equipment" placeholder="Machine, model or SKU" value={query} onChange={e=>setQuery(e.target.value)}/></div></header>{!connected&&<p className="eq-preview">Design preview · Sample catalogue and reference models. Prices, stock and reservations are not live.</p>}{load==="loading"?<p role="status">Loading connected equipment catalogue…</p>:load==="error"?<p role="alert">The connected catalogue could not be loaded. Reference models may still be explored.</p>:null}<div className="eq-families">{matches.map(f=><button key={f.name} type="button" className="eq-family-card" onClick={()=>selectFamily(f.name)}><div className="eq-family-visual">{f.image?<img src={f.image} alt="" loading="lazy"/>:<PackageSearch size={56}/>}</div><div><strong>{f.name}</strong><small>{f.products.length} catalogue items{f.models.length?` · ${f.models.length} fitment models`:""}{f.rentals.length?` · ${f.rentals.length} rentals`:""}</small><ArrowRight size={20}/></div></button>)}</div>{!matches.length&&load!=="loading"&&<p>No matching equipment found. <a href={routeHref("/parts")}>Search the model and part finder.</a></p>}</div>;

  return <div className="eq-workspace">
    <div className="eq-top"><button type="button" className="eq-back" onClick={()=>{selectFamily("");setQuery("");}}><ArrowLeft size={18}/> All equipment</button><span><MapPin size={16}/> {branch}</span></div>
    <header className="eq-identity"><div><span>{family.name}</span><h1>{machine}</h1><p>{selectedProduct?selectedProduct.sku:selectedModel?"Model-specific catalogue relationships":selectedRental?"Rental catalogue asset":"Choose a model or machine below."}</p></div><label className="eq-switch">Choose equipment<select aria-label="Choose equipment family" value={family.name} onChange={e=>selectFamily(e.target.value)}>{families.map(f=><option key={f.name}>{f.name}</option>)}</select><ChevronDown size={15}/></label></header>
    {!connected&&<p className="eq-preview">Design preview · No live stock, price or reservation confirmation.</p>}
    <nav className="eq-modes" aria-label="Machine actions" style={{gridTemplateColumns:`repeat(${modes.filter(m=>modeAllowed(m.id)).length},minmax(0,1fr))`}}>{modes.filter(m=>modeAllowed(m.id)).map(({id,label,Icon})=><button key={id} type="button" aria-pressed={mode===id} onClick={()=>setMode(id)}><Icon size={22}/>{label}</button>)}</nav>
    <div className="eq-body">
      <aside className="eq-machine-pane">
        {visual&&<div className="eq-machine-visual"><img src={visual} alt={selectedProduct?.name||selectedRental?.name||family.name}/></div>}
        <div className="eq-model-picker"><h2>Models & equipment</h2>{family.products.map(p=><button key={p.id} type="button" aria-pressed={p.id===productId} onClick={()=>selectProduct(p)}><span><strong>{p.name}</strong><small>{p.sku}</small></span><ChevronRight size={17}/></button>)}{family.models.filter(m=>!m.machineProducts.length).map(m=><button key={m.key} type="button" aria-pressed={selectedModel?.key===m.key} onClick={()=>selectModel(m)}><span><strong>{modelName(m)}</strong><small>{m.parts.length} mapped parts · fitment reference</small></span><ChevronRight size={17}/></button>)}{offersService("rentals")&&family.rentals.filter(r=>!r.productId||!family.products.some(p=>p.id===r.productId)).map(r=><button key={r.id} type="button" aria-pressed={r.id===rentalId} onClick={()=>selectRental(r)}><span><strong>{r.name}</strong><small>Rental asset</small></span><ChevronRight size={17}/></button>)}</div>
      </aside>
      <section className="eq-main" aria-label={mode+" workspace"}>
        {mode==="buy"&&<><div className="eq-content-heading"><h2>{selectedProduct?"Purchase this model":"Models available to purchase"}</h2><p>{selectedProduct?"Check branch stock and review the exact product.":"Choose a catalogue item to check stock by branch."}</p></div>{selectedProduct?<><div className="eq-buy-detail"><h3>{selectedProduct.name}</h3><p>{selectedProduct.description}</p>{connected&&selectedProduct.price>0?<strong>{fmt(selectedProduct.price,selectedProduct.currency)}</strong>:<span>Price requires live provider verification</span>}<a className="eq-primary" href={routeHref("/product/"+encodeURIComponent(selectedProduct.id))}>View product and purchase <ArrowRight size={18}/></a></div><BranchAvailability key={selectedProduct.id} productId={selectedProduct.id} connected={connected}/></>:purchaseModels.length?<div className="eq-offers">{purchaseModels.map(p=><button key={p.id} className="eq-offer" type="button" onClick={()=>selectProduct(p)}><img src={p.image} alt=""/><span><strong>{p.name}</strong><small>{p.sku}</small><small>{connected&&p.price>0?fmt(p.price,p.currency):"Price not verified"}</small></span><ChevronRight size={18}/></button>)}</div>:<div className="eq-empty">No purchase model has been linked to this equipment. <a href={routeHref("/search?q="+encodeURIComponent(machine))}>Search products</a></div>}</>}
        {mode==="rent"&&<><div className="eq-content-heading"><h2>Rent equipment</h2><p>{exactRentals.length?"Provider-linked rental assets for this model.":selectedRental?"Selected rental asset.":"Related rental search results. These are not confirmed to be the same model."}</p></div><div className="eq-dates"><label>Pickup / start<input type="date" value={start} onChange={e=>{setStart(e.target.value);setDateError("");}}/></label><label>Return / end<input type="date" min={start||undefined} value={end} onChange={e=>{setEnd(e.target.value);setDateError("");}}/></label><label>Fulfilment<select value={fulfilment} onChange={e=>setFulfilment(e.target.value)}><option value="">Choose later</option><option value="pickup">Pickup</option><option value="delivery">Delivery</option></select></label></div>{dateError&&<p role="alert">{dateError}</p>}{rentalOptions.length?<div className="eq-offers">{rentalOptions.map(r=><article className="eq-offer" key={r.id}><img src={r.image} alt=""/><span><strong>{r.name}</strong><small>{connected?r.branchAvailability:"Locations require live verification"}</small><small>{connected?r.availability+" · Dates not yet confirmed":"Sample rental asset"}</small><RentalDateCheck rental={r} start={start} end={end} connected={connected}/></span><button type="button" onClick={()=>{const problem=entryError("rent",{start,end});if(problem){setDateError(problem);return;}const p=new URLSearchParams();if(start)p.set("start",start);if(end)p.set("end",end);if(fulfilment)p.set("fulfillment",fulfilment);if(r.branchName&&isShoppingBranch(r.branchName)&&r.branchName!=="Online")p.set("branch",r.branchName);else if(branch!=="Online")p.set("branch",branch);go("/rental/"+encodeURIComponent(r.id)+"?"+p);}}>Review rental <ArrowRight size={16}/></button></article>)}</div>:<div className="eq-empty">No matching rental assets were returned for this machine or family. <a href={routeHref("/rentals?q="+encodeURIComponent(family.name))}>Search rental fleet</a></div>}<p className="eq-note">Location and requested dates are confirmed by the rental provider before reservation.</p></>}
        {(mode==="parts"||mode==="repair")&&<><div className="eq-content-heading"><h2>{mode==="parts"?"Open the machine":"Identify the problem area"}</h2><p>{selectedModel?modelName(selectedModel):"Select an exact model to use its published parts and assembly relationships."}</p></div>{!selectedModel&&family.models.length>0?<div className="eq-offers">{family.models.map(m=><button className="eq-offer" key={m.key} type="button" onClick={()=>selectModel(m)}><PackageSearch size={28}/><span><strong>{modelName(m)}</strong><small>{m.parts.length} mapped parts</small></span><ChevronRight size={18}/></button>)}</div>:selectedModel&&selectedModel.parts.length?<PartExplorer model={selectedModel} assembly={assembly} setAssembly={setAssembly} part={part} setPart={setPart} repair={mode==="repair"}/>:<div className="eq-empty"><CircleHelp size={25}/><p>No model-specific assembly data has been published for this selection. Exact compatibility will not be guessed.</p><a href={routeHref("/parts?q="+encodeURIComponent(machine))}>Find exact model or part</a></div>}{mode==="repair"&&<div className="eq-repair"><label>Describe the symptoms<textarea maxLength={500} rows={3} value={issue} onChange={e=>setIssue(e.target.value)} placeholder="What is happening? When did it start?"/></label>{assembly&&<p>Selected area: <strong>{assembly}</strong>{part?" · "+part.name:""}</p>}<a className="eq-primary" href={routeHref(machineRepairHref(selectedModel?.equipmentType||selectedProduct?.name||selectedRental?.name||family.name,selectedModel?modelName(selectedModel):selectedProduct?.sku||"",assembly,issue,branch,part?part.name+" ("+part.partNumber+")":undefined))}>Continue to repair request<ArrowRight size={18}/></a><p className="eq-note">This identifies your reported symptoms; it is not a diagnosis. Review before submitting.</p></div>}</>}
      </section>
      <ContextAssistant machine={machine} mode={mode} assembly={assembly} part={part} connected={connected}/>
    </div>
  </div>;
}
