import { useMemo } from "react";
import { PackageSearch, Wrench } from "lucide-react";
import { approvedEquipmentDiagrams } from "../../data/equipmentDiagrams";
import { previewEquipmentVisuals } from "../../data/previewEquipmentVisuals";
import { getCommerceDataMode } from "../../data/providerMode";
import { getAssemblies, type EquipmentModelFitment } from "../../lib/partsFitment";
import { resolveEquipmentVisual } from "../../lib/equipmentVisual";
import type { EquipmentDiagramEvidence } from "../../platform/contracts";
import type { EquipmentMode } from "../../lib/equipmentWorkspace";
import "../../styles/equipment-visual.css";

type Props={family:string;name:string;photo?:string;productId?:string;diagram?:EquipmentDiagramEvidence;modelDiagram?:EquipmentDiagramEvidence;model?:EquipmentModelFitment;mode:EquipmentMode;assembly?:string;onAssembly?:(assembly:string)=>void;compact?:boolean;representativePhoto?:boolean};
const previewChainPins=[
  {assembly:"Chain Brake",x:23,y:43},{assembly:"Ignition System",x:43,y:48},
  {assembly:"Cylinder",x:54,y:36},{assembly:"Tank Housing",x:65,y:62},{assembly:"Rewind Starter",x:80,y:52},
] as const;

export default function EquipmentVisual({family,name,photo,productId,diagram,modelDiagram,model,mode,assembly,onAssembly,compact=false,representativePhoto=false}:Props){
  const assemblies=useMemo(()=>model?getAssemblies(model):[],[model]);
  const diagrams=modelDiagram&&model?.key?[{...modelDiagram,modelKey:model.key}]:diagram&&productId?[{...diagram,productId,modelKey:model?.key},...approvedEquipmentDiagrams]:approvedEquipmentDiagrams;
  const visual=resolveEquipmentVisual({family,modelKey:model?.key,productId,photo,representativePhoto,preview:getCommerceDataMode()==="preview",assemblyCount:assemblies.length,mode},diagrams,previewEquipmentVisuals);
  const pins=(visual.verified?.hotspots||(visual.illustrative&&family.toLowerCase()==="chainsaws"?previewChainPins:[]))
    .filter(p=>(assemblies.some(a=>a.name===p.assembly)||(mode==="repair"&&Boolean(visual.verified)))&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100);
  const explosion=visual.view==="exploded";
  const assemblyView=visual.view==="assemblies";
  const reveal=explosion||assemblyView;
  return <figure className={"sc-equipment-visual"+(compact?" is-compact":"")+(reveal?" is-revealed":"")} data-mode={visual.view}>
    <div className="sc-equipment-visual__stage">
      <div className="sc-equipment-visual__layer sc-equipment-visual__assembled" aria-hidden={reveal}>
        {visual.assembled?<img src={visual.assembled} alt={visual.representative?name+" representative assembled machine":name+" complete equipment"} draggable={false}/>:visual.assembledAtlas?<div className="sc-equipment-visual__atlas" role="img" aria-label={family+" representative assembled machine"} style={{backgroundImage:"url("+visual.assembledAtlas.image+")",backgroundPosition:(visual.assembledAtlas.column*100)+"% "+(visual.assembledAtlas.row*100)+"%"}}/>:<div className="sc-equipment-visual__empty"><PackageSearch size={46} strokeWidth={1.3}/><span>Complete equipment image not supplied</span></div>}
      </div>
      {(visual.exploded||visual.atlas)&&<div className={"sc-equipment-visual__layer sc-equipment-visual__exploded"+(explosion?" is-visible":"")} aria-hidden={!explosion}>
        {visual.exploded?<div className="sc-equipment-visual__diagram"><img onLoad={e=>{const image=e.currentTarget;const parent=image.parentElement;if(parent&&image.naturalWidth&&image.naturalHeight){parent.style.aspectRatio=String(image.naturalWidth/image.naturalHeight);parent.style.setProperty("--diagram-ratio",String(image.naturalWidth/image.naturalHeight));}}} src={visual.exploded} alt={visual.illustrative?name+" illustrative exploded view":name+" approved exploded parts diagram"} draggable={false}/>{explosion&&onAssembly&&pins.map((pin,i)=><button type="button" key={pin.assembly} className="eq-hotspot sc-equipment-visual__pin" style={{left:pin.x+"%",top:pin.y+"%"}} aria-label={"Explore "+pin.assembly} aria-pressed={assembly===pin.assembly} onClick={()=>onAssembly(pin.assembly)}><span>{i+1}</span><span className="eq-hotspot-label">{pin.assembly}</span></button>)}</div>:visual.atlas&&<div className="sc-equipment-visual__atlas" role="img" aria-label={family+" illustrative exploded machine"} style={{backgroundImage:"url("+visual.atlas.image+")",backgroundPosition:(visual.atlas.column*100)+"% "+(visual.atlas.row*100)+"%"}}/>}
      </div>}
      {assemblyView&&<div className="sc-equipment-visual__assembly-map" aria-label="Mapped assembly view">
        {assemblies.map(a=><button type="button" key={a.name} onClick={()=>onAssembly?.(a.name)} disabled={!onAssembly} aria-pressed={assembly===a.name}><PackageSearch size={19}/><span><strong>{a.name}</strong><small>{a.count} mapped {a.count===1?"part":"parts"}</small></span></button>)}
      </div>}
      {!compact&&visual.view==="unavailable"&&<span className="sc-equipment-visual__service-note"><Wrench size={16}/> Service view</span>}
    </div>
    <figcaption>{visual.view==="exploded"?(visual.illustrative?"Illustrative exploded view · Exact model diagram not verified.":<a href={visual.verified?.sourceUrl} target="_blank" rel="noreferrer">{visual.verified?.sourceTitle}</a>):visual.view==="assemblies"?"Mapped assembly groups · Not physical component locations.":visual.view==="unavailable"?"Exact exploded diagram not supplied. Use the model-specific service controls.":visual.representative?"Representative assembled machine.":null}</figcaption>
  </figure>;
}
