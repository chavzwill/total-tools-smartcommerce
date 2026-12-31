import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, ChevronRight, CircleHelp, ExternalLink, HardHat, MapPin, PackageSearch, Search, Send, ShoppingBag, Sparkles, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createApiClient } from "../apiClient";
import { getProducts } from "../data/products";
import { getRentals,getRentalCatalogueStatus,mapPlatformRentalAsset } from "../data/rentals";
import IndexedEquipmentDiscovery from "./IndexedEquipmentDiscovery";
import { indexedEquipmentEnabled,getCommerceDataMode } from "../data/providerMode";
import EquipmentVisual from "../components/equipment/EquipmentVisual";
import { referenceFitmentCatalog } from "../data/partsReferenceCatalog";
import { getAdvisorResponse } from "../lib/advisor";
import { verifiedInventory } from "../lib/catalogueProductProjection";
import { loadBranchCatalogue,loadEquipmentFitment } from "../lib/branchCatalogue";
import { buildPartsFitmentIndex, getAssemblies, type EquipmentModelFitment, type FitmentPart } from "../lib/partsFitment";
import { buildEquipmentFamilies, equipmentFamiliesMatching, equipmentHref, resolveEquipmentIdentity,equipmentRepairEligibility, exactRentalMatches, relatedRentalSearch, rentalDateRecord, machineAssistantPrompt, machineRepairHref, type EquipmentMode } from "../lib/equipmentWorkspace";
import { getRoute, go, routeHref } from "../lib/router";
import { getShoppingBranch, SHOPPING_BRANCH_CHANGED_EVENT, setShoppingBranch, isShoppingBranch } from "../lib/shoppingBranch";
import { offersService } from "../lib/storefrontServices";
import { entryError } from "../lib/serviceEntry";
import type {ApprovedModelReference} from "../lib/modelReference.mjs";
import type { Branch, InventoryAvailability,PlatformPage,RentalAsset } from "../platform";
import type { Product, RentalItem } from "../types";
import { company } from "../styles/theme";
import { useVoiceWorkspace } from "../components/voice/VoiceExperience";
import { describeVoiceChoices, matchVoiceChoice, type VoiceChoice } from "../lib/voiceCommands";
import "../styles/equipment-workspace.css";

const api=createApiClient();
const modes=[{id:"buy",label:"Purchase",Icon:ShoppingBag},{id:"rent",label:"Rent",Icon:HardHat},{id:"parts",label:"Parts",Icon:PackageSearch},{id:"repair",label:"Repair",Icon:Wrench}] as const;
const modeAllowed=(mode:EquipmentMode)=>mode==="rent"?offersService("rentals"):mode==="repair"?offersService("repairs"):true;
const fmt=(price:number,currency="JMD")=>new Intl.NumberFormat("en-JM",{style:"currency",currency}).format(price);
const partKey=(p:FitmentPart)=>p.assembly+"::"+p.partNumber;
const modelName=(m:EquipmentModelFitment)=>[m.brand,m.model,m.variant].filter(Boolean).join(" · ");
const safeRecord=(r:InventoryAvailability)=>verifiedInventory(r);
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
function RentalDateCheck({rental,start,end,connected,native=false}:{rental:RentalItem;start:string;end:string;connected:boolean;native?:boolean}){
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
      const record=response.success?rentalDateRecord(native?response.data.filter(r=>r.metadata?.source==="provider-service-v1"&&r.metadata?.rentalAssetId===rental.id&&r.metadata?.startDate===start&&r.metadata?.endDate===end&&r.metadata?.quantityRequested===1):response.data,rental):undefined;
      setResult({scope,message:record?`Provider date check: ${record.status.replace(/_/g," ")}. Reservation still requires confirmation.`:"Date availability not confirmed by provider."});
    }catch{if(id===request.current)setResult({scope,message:"Date availability could not be checked."});}
  }
  if(!connected)return <small>Dates require live provider verification</small>;
  if(!rental.branchId)return <small>Provider location not identified; dates require confirmation.</small>;
  return <div className="eq-date-check"><button type="button" disabled={!ready||(result.scope===scope&&result.loading)} onClick={()=>void check()}>{result.scope===scope&&result.loading?"Checking…":"Check selected dates"}</button>{result.scope===scope&&result.message&&<small role="status">{result.message}</small>}</div>;
}
function PartExplorer({model,assembly,setAssembly,part,setPart,repair,connected,children}:{model:EquipmentModelFitment;assembly:string;setAssembly:(s:string)=>void;part:FitmentPart|undefined;setPart:(p:FitmentPart|undefined)=>void;repair:boolean;connected:boolean;children?:ReactNode}){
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
  return     <section className="eq-explorer-detail" aria-label="Selected assembly and component" ref={revealed}>
      {assembly?<><div className="eq-content-heading eq-assembly-heading"><div><h2>{assembly}</h2><p>{visible.length} mapped {visible.length===1?"component":"components"}</p></div><button type="button" className="eq-back" onClick={()=>chooseAssembly("")}><ArrowLeft size={16}/> All assemblies</button></div>{source&&<a className="eq-source" href={source.url} target="_blank" rel="noreferrer">Open exact reference diagram <ExternalLink size={15}/></a>}
      <div className="eq-part-list" aria-live="polite">{visible.map(p=><button key={partKey(p)} type="button" aria-pressed={part&&partKey(part)===partKey(p)} onClick={()=>setPart(p)}><span><strong>{p.name}</strong><small>OEM {p.partNumber}{p.reference?` · Diagram ref ${p.reference}`:""}</small></span><span>{p.product?"Catalogue match":"Reference only"}</span><ChevronRight size={16}/></button>)}</div></>:<><div className="eq-content-heading"><h2>{repair?"Select the problem area":"Select an assembly"}</h2><p>Choose an area on the machine or from the list.</p></div><div className="eq-assemblies" aria-label="Machine assemblies">{assemblies.map(a=><button key={a.name} type="button" aria-pressed={assembly===a.name} onClick={()=>chooseAssembly(assembly===a.name?"":a.name)}><span className="eq-assembly-index"><PackageSearch size={17}/></span><span><strong>{a.name}</strong><small>{a.count} mapped {a.count===1?"part":"parts"}</small></span><ChevronRight size={17}/></button>)}</div></>}
      {part&&<section className="eq-selected-part" aria-live="polite"><div><span>Selected component</span><h3>{part.name}</h3><p>OEM {part.partNumber}</p></div>{part.product?<><p>{connected&&part.product.price>0?`Catalogue price: ${fmt(part.product.price,part.product.currency)}`:"Price requires provider verification"}</p><a className="eq-primary" href={routeHref("/product/"+encodeURIComponent(part.product.id))}>View part and purchase <ArrowRight size={16}/></a>{connected&&<BranchAvailability key={part.product.id} productId={part.product.id} connected={connected}/>}</>:<p>Reference only. Provider product, price and stock have not been verified.</p>}</section>}
      {children}
    </section>;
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
  return <details className="eq-assistant"><summary><Sparkles size={20}/> <strong>Ask SmartCommerce</strong><span>Uses your current machine and selection</span><ChevronDown size={19}/></summary><div className="eq-assistant-body"><div className="eq-assistant-title"><div className="eq-ai-icon"><Sparkles size={21}/></div><div><h2>SmartCommerce AI</h2><p>Helping with {machine}</p></div></div><div className="eq-assistant-context"><span>{mode==="buy"?"Purchase":mode==="rent"?"Rental":mode==="repair"?"Repair":"Parts"}</span>{assembly&&<span>{assembly}</span>}{part&&<span>{part.name} · {part.partNumber}</span>}</div><form onSubmit={e=>{e.preventDefault();void ask();}}><label htmlFor="machine-question">Ask about this machine</label><textarea id="machine-question" rows={3} maxLength={500} value={question} onChange={e=>setQuestion(e.target.value)} placeholder={mode==="repair"?"Describe a symptom…":mode==="parts"?"Which part should I check?":"Ask about suitability, specifications or availability…"}/><button type="submit" disabled={!question.trim()||loading}>{loading?"Checking…":"Ask AI"}<Send size={16}/></button></form>{error&&<p role="status" className="eq-note">{error}</p>}{reply&&<p className="eq-ai-reply" role="status">{reply}</p>}<a href={routeHref("/assistant?prompt="+encodeURIComponent(machineAssistantPrompt(machine,mode,assembly,question||"Help me decide what to do next",part?.name,part?.partNumber)))}>Open full assistant <ArrowRight size={15}/></a><p className="eq-note">You choose. No orders or service requests are submitted by this panel.</p></div></details>;
}
function NativeAssetEntry({id}:{id:string}){
  const [error,setError]=useState(false);
  useEffect(()=>{let alive=true;void api.get<RentalAsset>("/platform/rentals/assets/"+encodeURIComponent(id)).then(r=>{if(!alive)return;if(!r.success||r.data.id!==id||r.data.metadata?.source!=="provider-service-v1"||!r.data.productId){setError(true);return;}go(equipmentHref({family:"",productId:r.data.productId,rentalId:id},"rent"));}).catch(()=>{if(alive)setError(true);});return()=>{alive=false;};},[id]);
  return <div className="eq-workspace">{error?<p role="alert">This rental asset could not be linked to a published exact machine. <a href={routeHref("/rentals")}>Explore rental fleet</a></p>:<p role="status">Verifying rental equipment…</p>}</div>;
}
export default function EquipmentWorkspace(){
  const q=getRoute().query;
  if(!indexedEquipmentEnabled())return <EquipmentDetail/>;
  const product=q.get("product")||"",model=q.get("model")||"",asset=q.get("asset")||"";
  if(!product&&!model)return asset?<NativeAssetEntry key={asset} id={asset}/>:<IndexedEquipmentDiscovery/>;
  return <EquipmentDetail native key={[product,model,asset].join("|")}/>;
}
function EquipmentDetail({native=false}:{native?:boolean}){

  const initial=getRoute().query;
  const connected=getCommerceDataMode()==="connected";
  const [products,setProducts]=useState<Product[]>(()=>connected?[]:getProducts());
  const [rentals,setRentals]=useState<RentalItem[]>(()=>!native&&offersService("rentals")?[...getRentals()]:[]);
  const [load,setLoad]=useState(connected?"loading":"ready");
  const [loadMessage,setLoadMessage]=useState("");
  const [scopedModel,setScopedModel]=useState<string|null>(null);
  const [modelReference,setModelReference]=useState<ApprovedModelReference>();
  const [fleetStatus,setFleetStatus]=useState<"idle"|"loading"|"ready"|"error">("idle");
  const [familyName,setFamilyName]=useState(initial.get("family")||"");
  const [productId,setProductId]=useState(initial.get("product")||"");
  const [modelKey,setModelKey]=useState(initial.get("model")||"");
  const [rentalId,setRentalId]=useState(initial.get("asset")||"");
  const [mode,setMode]=useState<EquipmentMode>(()=>{const v=initial.get("mode") as EquipmentMode;return modes.some(m=>m.id===v)&&modeAllowed(v)?v:"buy";});
  const [query,setQuery]=useState(initial.get("q")||"");
  const [assembly,setAssembly]=useState("");
  const [requestedAssembly,setRequestedAssembly]=useState(initial.get("assembly")||"");
  const [part,setPart]=useState<FitmentPart>();
  const [issue,setIssue]=useState("");
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [fulfilment,setFulfilment]=useState("");
  const [branch,setBranch]=useState(getShoppingBranch);
  const [dateError,setDateError]=useState("");
  useEffect(()=>{
    let alive=true;
    if(native){void loadEquipmentFitment(initial.get("product")||"",initial.get("model")||"").then(r=>{if(alive){setProducts(r.success?r.data.products:[]);setScopedModel(r.success?r.data.modelKey:null);setModelReference(r.success?r.data.reference:undefined);setLoad(r.success?"ready":"error");setLoadMessage(r.success?"":r.message);}}).catch(()=>{if(alive)setLoad("error");});}
    else if(connected)void loadBranchCatalogue("Online").then(r=>{if(alive){setProducts(r.success?r.data.products:[]);setLoad(r.success?"ready":"error");setLoadMessage(r.success?"":r.message);}}).catch(()=>{if(alive)setLoad("error");});
    const syncRentals=()=>{if(!native&&offersService("rentals"))setRentals([...getRentals()]);};
    const syncBranch=()=>setBranch(getShoppingBranch());
    window.addEventListener("smartcommerce:rentals-changed",syncRentals);
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT,syncBranch);
    return()=>{alive=false;window.removeEventListener("smartcommerce:rentals-changed",syncRentals);window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT,syncBranch);};
  },[connected,native]);
  const index=useMemo(()=>native?buildPartsFitmentIndex(products,modelReference?[modelReference]:[],scopedModel??""):buildPartsFitmentIndex(products,referenceFitmentCatalog),[products,native,scopedModel,modelReference]);
  const families=useMemo(()=>buildEquipmentFamilies(products,rentals,index.models),[products,rentals,index]);
  const rentalProductId=productId||(index.models.find(m=>m.key===modelKey)?.machineProducts.length===1?index.models.find(m=>m.key===modelKey)?.machineProducts[0].id:undefined);
  useEffect(()=>{
    if(!native||!offersService("rentals")||load!=="ready"||!rentalProductId||mode!=="rent"&&!rentalId)return;
    let alive=true;setFleetStatus("loading");setRentals([]);
    void (async()=>{
      try{
        const branches=await api.get<Branch[]>("/platform/branches");
        const branchNames=new Map(branches.success?branches.data.filter(b=>b.active).map(b=>[b.id,b.name]):[]);
        const items:RentalAsset[]=[];let cursor:string|undefined;const seen=new Set<string>();
        for(let page=1;page<=10;page++){
          const q=new URLSearchParams({productId:rentalProductId,page:String(page),pageSize:"48"});if(cursor)q.set("cursor",cursor);
          const r=await api.get<PlatformPage<RentalAsset>>("/platform/rentals/assets?"+q);
          if(!r.success||!Array.isArray(r.data.items)||r.data.items.length>48||r.data.items.some(a=>a.productId!==rentalProductId||seen.has(a.id)||a.metadata?.source!=="provider-service-v1"))throw Error();
          for(const a of r.data.items){if(seen.has(a.id))throw Error();seen.add(a.id);items.push(a);}
          if(!r.data.hasNextPage){if(alive){setRentals(items.map(a=>mapPlatformRentalAsset(a,undefined,a.branchId?branchNames.get(a.branchId):undefined)));setFleetStatus("ready");}return;}
          if(!r.data.nextCursor||r.data.nextCursor===cursor)throw Error();cursor=r.data.nextCursor;
        }throw Error();
      }catch{if(alive)setFleetStatus("error");}
    })();
    return()=>{alive=false;};
  },[native,load,rentalProductId,mode,rentalId]);
  const identity=resolveEquipmentIdentity(families,products,native?rentals.filter(r=>r.productId===rentalProductId):rentals,index.models,{family:familyName,productId,modelKey,rentalId});
  const selectedProduct=identity.conflict?undefined:identity.product;
  const selectedRental=identity.conflict?undefined:identity.rental;
  const family=identity.conflict?undefined:identity.family;
  const selectedModel=identity.conflict?undefined:identity.model;
  const exactProduct=selectedProduct||(selectedModel?.machineProducts.length===1?selectedModel.machineProducts[0]:undefined);
  const repairEligibility=equipmentRepairEligibility(exactProduct,connected);
  const repairAllowed=repairEligibility!=="not_offered";
  const rentAllowed=exactProduct?.rentable!==false;
  useEffect(()=>{if(mode==="repair"&&!repairAllowed||mode==="rent"&&!rentAllowed)setMode("buy");},[mode,repairAllowed,rentAllowed]);
  const machine=selectedModel?modelName(selectedModel):selectedProduct?.name||selectedRental?.name||family?.name||"Equipment";
  const actualPhoto=(p?:Product)=>p?.equipmentImage===null?undefined:p?.equipmentImage||p?.image;
  const exactVisual=actualPhoto(selectedProduct)||(selectedModel?.machineProducts.length===1?actualPhoto(selectedModel.machineProducts[0]):undefined)||(selectedRental?.equipmentImage===null?undefined:selectedRental?.equipmentImage||selectedRental?.image);
  const visual=exactVisual||(!selectedProduct&&!selectedModel&&!selectedRental?family?.image:undefined);
  const matches=equipmentFamiliesMatching(families,query);
  const exactRentals=exactRentalMatches(rentals,exactProduct?.id);
  const related=family?relatedRentalSearch(rentals,family.name):[];
  const rentalOptions=!rentAllowed?[]:selectedRental?[selectedRental]:native?exactRentals:exactRentals.length?exactRentals:[...new Map([...(family?.rentals||[]),...related].map(r=>[r.id,r])).values()];
  const purchaseModels=family?.products.filter(p=>p.purchasable!==false)||[];
  // A deep-linked assembly must match the selected exact fitment model.
  useEffect(()=>{if(selectedModel&&requestedAssembly){setRequestedAssembly("");if(getAssemblies(selectedModel).some(a=>a.name===requestedAssembly))setAssembly(requestedAssembly);}},[selectedModel?.key,requestedAssembly]);
  useEffect(()=>{
    const syncRoute=()=>{const r=getRoute();if(r.path!=="/equipment")return;if(native){const m=r.query.get("mode") as EquipmentMode;setMode(modes.some(v=>v.id===m)&&modeAllowed(m)?m:"buy");setRequestedAssembly(r.query.get("assembly")||"");setAssembly("");setPart(undefined);setIssue("");return;}setFamilyName(r.query.get("family")||"");setProductId(r.query.get("product")||"");setModelKey(r.query.get("model")||"");setRentalId(r.query.get("asset")||"");setQuery(r.query.get("q")||"");const m=r.query.get("mode") as EquipmentMode;setMode(modes.some(v=>v.id===m)&&modeAllowed(m)?m:"buy");setRequestedAssembly(r.query.get("assembly")||"");setAssembly("");setPart(undefined);setIssue("");};
    window.addEventListener("hashchange",syncRoute);return()=>window.removeEventListener("hashchange",syncRoute);
  },[native]);
  const resetSpecific=()=>{setRequestedAssembly("");setAssembly("");setPart(undefined);setIssue("");setDateError("");};
  function selectFamily(name:string){if(native){go("/equipment"+(name?"?q="+encodeURIComponent(name):""));return;}setFamilyName(name);setProductId("");setModelKey("");setRentalId("");resetSpecific();}
  function selectProduct(p:Product){setProductId(p.id);setModelKey("");setRentalId("");resetSpecific();}
  function selectModel(m:EquipmentModelFitment){setProductId(m.machineProducts.length===1?m.machineProducts[0].id:"");setModelKey(m.key);setRentalId("");resetSpecific();}
  function selectRental(r:RentalItem){setFamilyName(families.find(f=>f.rentals.some(a=>a.id===r.id))?.name||"");setRentalId(r.id);setProductId(r.productId||"");setModelKey("");resetSpecific();}
  useEffect(()=>{
    if(identity.conflict||connected&&load==="loading")return;
    const href=equipmentHref({family:family?.name||familyName,productId,modelKey:selectedModel?.key||modelKey,rentalId,assembly},mode);
    const [path,q=""]=href.split("?");
    const params=new URLSearchParams(q);if(query&&!family)params.set("q",query);
    window.history.replaceState(null,"",window.location.pathname+window.location.search+"#"+path+(params.size?"?"+params:""));
  },[family?.name,familyName,productId,modelKey,rentalId,mode,query,assembly,selectedModel?.key,identity.conflict,load,connected]);
  // Typed and spoken commands use the same governed catalogue and the same state setters as touch and mouse.
  useVoiceWorkspace({
    path:"/equipment",
    key:[family?.name||"",productId,modelKey,rentalId,mode,assembly,part?.partNumber||"",branch].join("|"),
    help:family?"Try list models, switch to purchase, switch to rent, switch to parts, list assemblies, select assembly, list parts, select part by OEM number, or describe symptoms. Say stop listening to end voice.":"Say list equipment, select family followed by its name, or search equipment followed by a model.",
    prompt:question=>machineAssistantPrompt(machine,mode,assembly,question,part?.name,part?.partNumber),
    handle:command=>{
      const familyChoices=families.map(f=>({label:f.name,value:f}));
      const modelChoices:VoiceChoice<{product?:Product;model?:EquipmentModelFitment}>[]=[
        ...(family?.products||[]).map(p=>({label:p.name,aliases:[p.sku],value:{product:p}})),
        ...(family?.models||[]).filter(m=>!m.machineProducts.length||m.machineProducts.length>1).map(m=>({label:modelName(m),aliases:[m.model,m.brand+" "+m.model],value:{model:m}})),
      ];
      const assemblyChoices=selectedModel?getAssemblies(selectedModel).map(a=>({label:a.name,value:a.name})):[];
      const partChoices=(selectedModel?.parts||[]).filter(p=>Boolean(assembly)&&p.assembly===assembly).map(p=>({label:p.name+" (OEM "+p.partNumber+")",aliases:[p.name,p.partNumber],value:p}));
      const rentalChoices=rentalOptions.map(r=>({label:r.name,value:r}));
      function choose<T>(query:string,choices:VoiceChoice<T>[],apply:(choice:T)=>string) {
        const {matches}=matchVoiceChoice(query,choices);
        if(matches.length!==1)return {text:matches.length?"That matches more than one option. "+describeVoiceChoices(matches,"matches")+" Say the exact name or model number.":"No exact or unique match in this view. "+describeVoiceChoices(choices,"options")};
        return {text:apply(matches[0].value)};
      }
      if(command.kind==="mode"){
        if(!modeAllowed(command.mode)||(command.mode==="repair"&&!repairAllowed)||(command.mode==="rent"&&!rentAllowed))return {text:"This retailer does not offer that service."};
        setMode(command.mode);
        return {text:`Showing ${command.mode==="buy"?"purchase":command.mode} options${family?" for "+machine:""}. ${!family?"Select an equipment family first.":command.mode==="parts"||command.mode==="repair"?"Say list assemblies to explore this machine.":""}`};
      }
      if(command.kind==="search"&&command.target==="equipment"){
        const match=matchVoiceChoice(command.query,familyChoices).matches;
        if(match.length===1){selectFamily(match[0].value.name);return {text:"Opened "+match[0].label+". Say list models."};}
        selectFamily("");setQuery(command.query);return {text:"Searching equipment for "+command.query+". Say list equipment to hear results."};
      }
      if(command.kind==="list"){
        if(load==="loading")return {text:"The connected equipment catalogue is loading. Ask again when it is ready."};
        if(command.target==="family"||(!family&&command.target==="result"))return {text:describeVoiceChoices(matches.map(f=>({label:f.name,value:f})),"equipment families")};
        if(!family)return {text:"Select an equipment family first."};
        if(command.target==="model"||command.target==="product"||command.target==="result")return {text:describeVoiceChoices(modelChoices,"models")};
        if(command.target==="rental")return {text:offersService("rentals")?describeVoiceChoices(rentalChoices,"rental assets")+(exactRentals.length?"":" Related assets are not confirmed to be the same model."):"This retailer does not offer rentals."};
        if(command.target==="assembly")return {text:describeVoiceChoices(assemblyChoices,"mapped assemblies")};
        if(command.target==="part")return {text:assembly?describeVoiceChoices(partChoices,"mapped components"):"Select an assembly first. "+describeVoiceChoices(assemblyChoices,"assemblies")};
      }
      if(command.kind==="select"){
        if(command.target==="family"||(!family&&command.target==="result"))return choose(command.query,familyChoices,f=>{selectFamily(f.name);return "Opened "+f.name+". Say list models or choose an action.";});
        if(!family)return {text:"Choose an equipment family first."};
        if(command.target==="model"||command.target==="product"||command.target==="result")return choose(command.query,modelChoices,c=>{if(c.product){selectProduct(c.product);return "Selected "+c.product.name+".";}if(c.model){selectModel(c.model);return "Selected "+modelName(c.model)+".";}return "No model selected.";});
        if(command.target==="rental")return offersService("rentals")?choose(command.query,rentalChoices,r=>{selectRental(r);setMode("rent");return "Selected rental asset "+r.name+". Availability and dates still need verification.";}):{text:"This retailer does not offer rentals."};
        if(command.target==="assembly")return choose(command.query,assemblyChoices,name=>{if(mode!=="parts"&&mode!=="repair")setMode("parts");setAssembly(name);setPart(undefined);return "Selected "+name+". Say list parts to hear the mapped components.";});
        if(command.target==="part"){
          if(!assembly)return {text:"Select an assembly first."};
          return choose(command.query,partChoices,p=>{setPart(p);if(mode!=="parts"&&mode!=="repair")setMode("parts");return p.name+", OEM "+p.partNumber+(p.product?". Catalogue match; open the part to verify price and availability.":". Reference only; provider stock is not verified.");});
        }
      }
      if(command.kind==="rental-dates"||command.kind==="fulfilment"){
        if(!modeAllowed("rent")||!rentAllowed)return {text:"Rental service is not offered for this selection."};
        if(!family)return {text:"Select equipment before setting rental dates or fulfilment."};
        if(command.kind==="rental-dates"){
          if(!command.start||!command.end||entryError("rent",{start:command.start,end:command.end}))return {text:"Say both valid dates with a year, and ensure the end is not before the start. For example set rental dates January 2 2027 to January 5 2027."};
          setStart(command.start);setEnd(command.end);setDateError("");setMode("rent");
          return {text:"Rental draft dates "+command.start+" to "+command.end+". These dates require live verification."};
        }
        setFulfilment(command.value);setMode("rent");return {text:"Rental draft set to "+command.value+". No reservation has been made."};
      }
      if(command.kind==="symptoms"){
        if(!modeAllowed("repair")||!repairAllowed)return {text:"Repair service is not offered for this selection."};
        if(!family)return {text:"Choose the equipment before describing its symptoms."};
        setMode("repair");setIssue(command.text.slice(0,500));return {text:"I added those symptoms to your repair draft. Nothing has been submitted."};
      }
    },
  });
  if(native&&!family)return <div className="eq-workspace"><a className="eq-back" href={routeHref("/equipment")}><ArrowLeft size={16}/> All equipment</a>{load==="loading"||rentalId&&fleetStatus==="loading"?<p role="status">Opening exact machine…</p>:<p role="alert">{loadMessage||"The selected machine, model or rental asset could not be verified. Choose another result."}</p>}</div>;
  if(!family)return <div className="eq-workspace"><header className="eq-directory-head"><div><a className="eq-back" href={routeHref("/")}><ArrowLeft size={16}/> Home</a><h1>Find your equipment.</h1><p>Choose a machine to see purchase options, parts{offersService("rentals")?", rentals":""}{offersService("repairs")?" and repairs":""}.</p></div><div className="eq-directory-search"><Search size={22}/><input aria-label="Search equipment" placeholder="Machine, model or SKU" value={query} onChange={e=>setQuery(e.target.value)}/></div></header>{!connected&&<p className="eq-preview">Design preview · Sample catalogue and reference models. Prices, stock and reservations are not live.</p>}{load==="loading"?<p role="status">Loading connected equipment catalogue…</p>:load==="error"?<p role="alert">{loadMessage||"The connected catalogue could not be loaded. Reference models may still be explored."}</p>:null}{identity.conflict&&load!=="loading"&&<p role="alert" className="eq-preview">The selected product, model or rental asset could not be verified together. Choose equipment again; no compatibility is assumed.</p>}<div className="eq-families">{matches.map(f=><button key={f.name} type="button" className="eq-family-card" onClick={()=>selectFamily(f.name)}><div className="eq-family-visual">{f.image?<img src={f.image} alt="" loading="lazy"/>:<PackageSearch size={56}/>}</div><div><strong>{f.name}</strong><small>{f.products.length} catalogue items{f.models.length?` · ${f.models.length} fitment models`:""}{f.rentals.length?` · ${f.rentals.length} rentals`:""}</small><ArrowRight size={20}/></div></button>)}</div>{!matches.length&&load!=="loading"&&<p>No matching equipment found. <a href={routeHref("/parts")}>Search the model and part finder.</a></p>}</div>;

  const partMode=mode==="parts"||mode==="repair";
  const hasSelection=Boolean(selectedProduct||selectedModel||selectedRental);
  const selectionValue=selectedRental?"asset:"+selectedRental.id:selectedModel&&modelKey?"model:"+selectedModel.key:selectedProduct?"product:"+selectedProduct.id:selectedModel?"model:"+selectedModel.key:"";
  const clearSelection=()=>{if(native){go("/equipment");return;}setProductId("");setModelKey("");setRentalId("");resetSpecific();};
  const repairForm=mode==="repair"&&repairAllowed?<div className="eq-repair">{repairEligibility==="unconfirmed"&&<p className="eq-note">Repair eligibility for this exact model requires provider confirmation. This is a request for assessment, not a booking.</p>}<label>Describe the symptoms<textarea maxLength={500} rows={3} value={issue} onChange={e=>setIssue(e.target.value)} placeholder="What is happening? When did it start?"/></label>{assembly&&<p>Reported area: <strong>{assembly}</strong>{part?" · "+part.name:""}</p>}<a className="eq-primary" href={routeHref(machineRepairHref(selectedModel?.equipmentType||selectedProduct?.name||selectedRental?.name||family.name,selectedModel?modelName(selectedModel):selectedProduct?.sku||"",assembly,issue,branch,part?part.name+" ("+part.partNumber+")":undefined))}>Continue to repair request<ArrowRight size={18}/></a><p className="eq-note">Review your request before submitting. This is not a diagnosis.</p></div>:null;
  return <div className="eq-workspace">
    <div className="eq-top"><button type="button" className="eq-back" onClick={()=>{selectFamily("");setQuery("");}}><ArrowLeft size={17}/> All equipment</button><span><MapPin size={16}/> {branch}</span></div>
    <header className="eq-identity"><div><h1>{machine}</h1><p>{selectedProduct?selectedProduct.sku:selectedModel?selectedModel.equipmentType:selectedRental?"Rental catalogue asset":""}</p></div>
      <div className="eq-selectors">
        <label className="eq-switch">Equipment family<select aria-label="Choose equipment family" value={family.name} onChange={e=>selectFamily(e.target.value)}>{families.map(f=><option key={f.name}>{f.name}</option>)}</select><ChevronDown size={15}/></label>
        {(hasSelection||mode!=="buy")&&<label className="eq-switch">Model / asset<select aria-label="Choose model or rental asset" value={selectionValue} onChange={e=>{const v=e.target.value;if(!v){clearSelection();return;}const p=family.products.find(p=>"product:"+p.id===v);const m=family.models.find(m=>"model:"+m.key===v);const r=family.rentals.find(r=>"asset:"+r.id===v);if(p)selectProduct(p);else if(m)selectModel(m);else if(r)selectRental(r);}}>
          {!(family.models.length===1&&!family.products.length&&!family.rentals.length)&&<option value="">All models</option>}
          {family.products.length>0&&<optgroup label="Catalogue models">{family.products.map(p=><option value={"product:"+p.id} key={p.id}>{p.name} · {p.sku}</option>)}</optgroup>}
          {family.models.length>0&&<optgroup label="Fitment references">{family.models.map(m=><option value={"model:"+m.key} key={m.key}>{modelName(m)}</option>)}</optgroup>}
          {offersService("rentals")&&family.rentals.length>0&&<optgroup label="Rental assets">{family.rentals.map(r=><option value={"asset:"+r.id} key={r.id}>{r.name}</option>)}</optgroup>}
        </select><ChevronDown size={15}/></label>}
      </div>
    </header>
    <nav className="eq-modes" aria-label="Machine actions">{modes.filter(m=>modeAllowed(m.id)&&(m.id!=="repair"||repairAllowed)&&(m.id!=="rent"||rentAllowed)).map(({id,label,Icon})=><button key={id} type="button" aria-pressed={mode===id} onClick={()=>setMode(id)}><Icon size={21}/>{label}</button>)}</nav>
    {!connected&&<p className="eq-preview">Design preview · Live prices, stock and reservations are not connected.</p>}{connected&&load!=="ready"&&<p className="eq-preview" role="status">{load==="loading"?"Checking connected catalogue…":loadMessage||"Connected catalogue could not be loaded. Exact references only."}</p>}
    <ContextAssistant machine={machine} mode={mode} assembly={assembly} part={part} connected={connected}/>
    <div className="eq-body">
      <div className="eq-machine-pane">
        <div className="eq-explorer-head"><h2>{partMode?(mode==="repair"?"Where is the problem?":"Explore the machine"):"Complete machine"}</h2>{partMode&&selectedModel&&<span>{getAssemblies(selectedModel).length} assemblies</span>}</div>
        <EquipmentVisual family={family.name} name={machine} mode={mode} photo={visual} productId={exactProduct?.id} diagram={exactProduct?.equipmentDiagram} modelDiagram={native&&selectedModel?.key===scopedModel?modelReference?.diagram:undefined} model={selectedModel} assembly={assembly} representativePhoto={!exactVisual} onAssembly={name=>{setAssembly(name);setPart(undefined);window.requestAnimationFrame(()=>{const node=document.querySelector(".eq-explorer-detail");if(node&&node.getBoundingClientRect().top>window.innerHeight-145)node.scrollIntoView({block:"nearest",behavior:"auto"});});}}/>
      </div>
      {partMode&&selectedModel&&selectedModel.parts.length?<PartExplorer model={selectedModel} assembly={assembly} setAssembly={setAssembly} part={part} setPart={setPart} repair={mode==="repair"} connected={connected}>{repairForm}</PartExplorer>:<section className="eq-main" aria-label={mode+" workspace"}>
        {mode==="buy"&&<><div className="eq-content-heading"><h2>{selectedProduct&&selectedProduct.purchasable!==false?"Purchase this model":"Models available to purchase"}</h2><p>{selectedProduct&&selectedProduct.purchasable!==false?"Check branch stock and review the exact product.":"Choose a catalogue item to check stock by branch."}</p></div>{selectedProduct&&selectedProduct.purchasable!==false?<><div className="eq-buy-detail"><h3>{selectedProduct.name}</h3><p>{selectedProduct.description}</p>{connected&&selectedProduct.price>0?<strong>{fmt(selectedProduct.price,selectedProduct.currency)}{native?" · Catalogue price":""}</strong>:<span>Price requires live provider verification</span>}<a className="eq-primary" href={routeHref("/product/"+encodeURIComponent(selectedProduct.id))}>View product and purchase <ArrowRight size={18}/></a></div><BranchAvailability key={selectedProduct.id} productId={selectedProduct.id} connected={connected}/></>:purchaseModels.length?<div className="eq-offers">{purchaseModels.map(p=><button key={p.id} className="eq-offer" type="button" onClick={()=>selectProduct(p)}><img src={p.image} alt=""/><span><strong>{p.name}</strong><small>{p.sku}</small><small>{connected&&p.price>0?fmt(p.price,p.currency):"Price not verified"}</small></span><ChevronRight size={18}/></button>)}</div>:<div className="eq-empty">No purchase model has been linked to this equipment. <a href={routeHref("/search?q="+encodeURIComponent(machine))}>Search products</a></div>}</>}
        {mode==="rent"&&<><div className="eq-content-heading"><h2>Rent equipment</h2><p>{exactRentals.length?"Provider-linked rental assets for this model.":selectedRental?"Selected rental asset." :native?"Only exact product-linked assets are shown.":"Related rental search results. These are not confirmed to be the same model."}</p></div><div className="eq-dates"><label>Pickup / start<input type="date" value={start} onChange={e=>{setStart(e.target.value);setDateError("");}}/></label><label>Return / end<input type="date" min={start||undefined} value={end} onChange={e=>{setEnd(e.target.value);setDateError("");}}/></label><label>Fulfilment<select value={fulfilment} onChange={e=>setFulfilment(e.target.value)}><option value="">Choose later</option><option value="pickup">Pickup</option><option value="delivery">Delivery</option></select></label></div>{dateError&&<p role="alert">{dateError}</p>}{rentalOptions.length?<div className="eq-offers">{rentalOptions.map(r=><article className="eq-offer" key={r.id}><img src={r.image} alt=""/><span><strong>{r.name}</strong><small>{connected?r.branchAvailability:"Locations require live verification"}</small><small>{connected?r.availability+" · Dates not yet confirmed":"Sample rental asset"}</small><RentalDateCheck rental={r} start={start} end={end} connected={connected} native={native}/></span><button type="button" onClick={()=>{const problem=entryError("rent",{start,end});if(problem){setDateError(problem);return;}const p=new URLSearchParams();if(start)p.set("start",start);if(end)p.set("end",end);if(fulfilment)p.set("fulfillment",fulfilment);if(r.branchName&&isShoppingBranch(r.branchName)&&r.branchName!=="Online")p.set("branch",r.branchName);else if(branch!=="Online")p.set("branch",branch);go("/rental/"+encodeURIComponent(r.id)+"?"+p);}}>Review rental <ArrowRight size={16}/></button></article>)}</div>:<div className="eq-empty">{connected&&(native?fleetStatus!=="ready":getRentalCatalogueStatus()!=="ready")?"The provider rental fleet has not been verified.":"No matching rental assets were returned for this machine or family."} <a href={routeHref("/rentals?q="+encodeURIComponent(family.name))}>Search rental fleet</a></div>}<p className="eq-note">Location and requested dates are confirmed by the rental provider before reservation.</p></>}
        {partMode&&<><div className="eq-content-heading"><h2>{mode==="parts"?"Find the exact part":"Identify the problem area"}</h2><p>{family.models.length&&!selectedModel?"Select an exact fitment model using the model selector above.":mode==="repair"&&(exactProduct?.equipmentDiagram?.hotspots.length||modelReference?.diagram?.hotspots.length)?"Select a highlighted area on the approved model diagram, then describe the symptoms.":"No model-specific assembly data has been published for this selection."}</p></div>
          {!selectedModel&&family.models.length?null:<div className="eq-empty"><p>Exact compatibility will not be guessed.</p><a href={routeHref("/parts?q="+encodeURIComponent(machine))}>Find exact model or part <ArrowRight size={16}/></a></div>}
          {repairForm}</>}
      </section>}
    </div>
  </div>;
}
