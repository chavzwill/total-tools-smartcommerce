import {ArrowLeft,ArrowRight,PackageSearch,Search} from "lucide-react";
import {useEffect,useState} from "react";
import {loadIndexedBranchCatalogue} from "../lib/branchCatalogue";
import {equipmentHref,type EquipmentMode} from "../lib/equipmentWorkspace";
import {modelKey} from "../lib/partsFitment";
import {getRoute,go,routeHref} from "../lib/router";
import {useVoiceWorkspace} from "../components/voice/VoiceExperience";
import {matchVoiceChoice,describeVoiceChoices} from "../lib/voiceCommands";
import type {Product} from "../types";
import "../styles/equipment-workspace.css";

const spec=(p:Product,k:string)=>p.specs[k]?.trim()||"";
function modelsFor(p:Product){
  const brand=spec(p,"Brand"),family=spec(p,"Equipment Family"),variant=spec(p,"Model Variant");
  return brand&&family?Array.from(new Set(spec(p,"Compatible Models").split(/[,;|\n]+/).map(m=>m.trim()).filter(Boolean))).map(model=>({label:[brand,model,variant].filter(Boolean).join(" · "),key:modelKey(brand,family,model,variant)})):[];
}
export default function IndexedEquipmentDiscovery({parts=false}:{parts?:boolean}){
  const route=getRoute(),initial=route.query;
  const requestedMode=initial.get("mode") as EquipmentMode;
  const mode:EquipmentMode=parts?"parts":["buy","rent","repair","parts"].includes(requestedMode)?requestedMode:"buy";
  const [kind,setKind]=useState<"machine"|"part">("machine");
  const [input,setInput]=useState(initial.get("q")||initial.get("family")||"");
  const [search,setSearch]=useState(input.trim());
  const [request,setRequest]=useState<{cursor?:string;revision?:string;attempt:number}>({attempt:0});
  const [state,setState]=useState<{items:Product[];next?:string;revision?:string;loading:boolean;error?:string}>({items:[],loading:true});
  useEffect(()=>{
    let alive=true;setState({items:[],loading:true});
    void loadIndexedBranchCatalogue("Online",{equipmentKind:kind,search:search||undefined,sort:search?"best":"name",cursor:request.cursor,snapshotRevision:request.revision}).then(r=>{
      if(!alive)return;
      setState(r.success?{items:r.data.products,next:r.data.nextCursor,revision:r.data.snapshotRevision,loading:false}:{items:[],loading:false,error:r.message});
    }).catch(()=>{if(alive)setState({items:[],loading:false,error:"Equipment discovery is temporarily unavailable."});});
    return()=>{alive=false;};
  },[kind,search,request]);
  const startSearch=(q:string)=>{setInput(q);setSearch(q.trim());setRequest(r=>({attempt:r.attempt+1}));};
  const hrefFor=(p:Product)=>equipmentHref({family:"",productId:p.id},mode);
  useVoiceWorkspace({
    path:parts?"/parts":"/equipment",key:[kind,search,request.attempt].join("|"),
    help:"Say search equipment followed by a name, model or SKU. Say list equipment or select model followed by its exact name.",
    prompt:q=>"Equipment catalogue search. Do not infer fitment or stock. "+q,
    handle:cmd=>{
      if(cmd.kind==="search"){startSearch(cmd.query);return {text:"Searching the published catalogue for "+cmd.query+"."};}
      const choices=state.items.map(p=>({label:p.name,aliases:[p.sku],value:p}));
      if(cmd.kind==="list")return {text:state.loading?"Searching equipment.":describeVoiceChoices(choices,"results")};
      if(cmd.kind==="select"){const {matches}=matchVoiceChoice(cmd.query,choices);if(matches.length!==1)return {text:"Choose one exact result. "+describeVoiceChoices(choices,"results")};const p=matches[0].value;if(kind==="part")go("/product/"+encodeURIComponent(p.id));else go(hrefFor(p));return {text:"Opening "+p.name+"."};}
    },
  });
  return <div className="eq-workspace"><header className="eq-directory-head"><div><a className="eq-back" href={routeHref("/")}><ArrowLeft size={16}/> Home</a><h1>{parts?"Find your exact part.":"Find your equipment."}</h1><p>{parts?"Start with the machine, or look up an OEM part number.":"Select the complete machine, then choose what you want to do."}</p></div>
  <form className="eq-directory-search" onSubmit={e=>{e.preventDefault();startSearch(input);}}><Search size={22}/><input aria-label="Search published equipment" maxLength={300} placeholder={kind==="part"?"Part name, OEM or SKU":"Machine, model or SKU"} value={input} onChange={e=>setInput(e.target.value)}/><button className="eq-primary" type="submit">Search</button></form></header>
  <nav className="eq-modes" aria-label="Discovery type"><button type="button" aria-pressed={kind==="machine"} onClick={()=>{setKind("machine");setRequest(r=>({attempt:r.attempt+1}));}}>Machines</button><button type="button" aria-pressed={kind==="part"} onClick={()=>{setKind("part");setRequest(r=>({attempt:r.attempt+1}));}}>Parts &amp; OEM numbers</button></nav>
  {state.loading?<p role="status">Searching the published catalogue…</p>:state.error?<div role="alert" className="eq-empty">{state.error} <button type="button" onClick={()=>startSearch(search)}>Restart search</button></div>:<><div className="eq-families">{state.items.map(p=><article className="eq-family-card" key={p.id}><a href={routeHref(kind==="machine"?hrefFor(p):"/product/"+encodeURIComponent(p.id))}><div className="eq-family-visual">{p.equipmentImage?<img src={p.equipmentImage} alt="" loading="lazy"/>:<PackageSearch size={50}/>}</div><div><strong>{p.name}</strong><small>{p.sku}{kind==="part"&&spec(p,"Manufacturer Part Number")?" · OEM "+spec(p,"Manufacturer Part Number"):""}</small><ArrowRight size={18}/></div></a>{kind==="part"&&modelsFor(p).map(m=><a key={m.key} className="eq-back" href={routeHref(equipmentHref({family:"",modelKey:m.key},"parts"))}>Explore {m.label} <ArrowRight size={15}/></a>)}</article>)}</div>{!state.items.length&&<p role="status">No published matches. Try another model, SKU or OEM number.</p>}{state.next&&<button className="eq-primary" type="button" onClick={()=>setRequest(r=>({cursor:state.next,revision:state.revision,attempt:r.attempt+1}))}>Next results <ArrowRight size={17}/></button>}{request.cursor&&<button className="eq-back" type="button" onClick={()=>startSearch(search)}>Back to first results</button>}</>}
  </div>;
}
