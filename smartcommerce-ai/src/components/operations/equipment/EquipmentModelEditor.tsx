import {useEffect,useMemo,useState,type MouseEvent} from "react";
import {Image as ImageIcon,Plus,Trash2,Upload,Check,Layers,Maximize2} from "lucide-react";
import {validateModelReference,type ApprovedModelReference} from "../../../lib/modelReference.mjs";
import {hotspotCoordinates} from "../../../lib/equipmentStudioGeometry.mjs";
import type {ReferenceFitmentPart,ReferenceFitmentSource} from "../../../data/partsReferenceCatalog";

const emptyPart:ReferenceFitmentPart={name:"",partNumber:"",assembly:""};
const norm=(v:string)=>v.trim().toLowerCase().replace(/\s+/g," ");
const safeHttps=(v:string)=>{try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password;}catch{return false;}};
const bounded=(v:number)=>Math.round(Math.max(0,Math.min(100,v))*10)/10;
type Props={draft:ApprovedModelReference;onChange:(model:ApprovedModelReference)=>void;onSave:()=>void;onDiscard:()=>void;busy:boolean;dirty:boolean};
export default function EquipmentModelEditor({draft,onChange,onSave,onDiscard,busy,dirty}:Props){
  const [componentQuery,setComponentQuery]=useState("");
  const [page,setPage]=useState(0);
  const [selectedPart,setSelectedPart]=useState<number>();
  const [view,setView]=useState<"assembled"|"exploded">("exploded");
  const [localImages,setLocalImages]=useState<{assembled?:string;exploded?:string}>({});
  const [remoteImages,setRemoteImages]=useState<{assembled?:string;exploded?:string}>({});
  const [assembly,setAssembly]=useState("");
  const [imageReady,setImageReady]=useState(false);
  const [imageError,setImageError]=useState("");
  const diagram=draft.diagram;
  const valid=Boolean(validateModelReference(draft));
  const assemblies=useMemo(()=>[...new Set(draft.parts.map(p=>p.assembly.trim()).filter(Boolean))].sort(),[draft.parts]);
  const rows=useMemo(()=>draft.parts.map((part,index)=>({part,index})).filter(({part})=>norm([part.name,part.partNumber,part.assembly].join(" ")).includes(norm(componentQuery))),[draft.parts,componentQuery]);
  const selected=selectedPart===undefined?undefined:draft.parts[selectedPart];
  const imageSource=localImages[view]||remoteImages[view];
  const selectedPin=diagram?.hotspots.find(p=>p.assembly===assembly);
  const update=(patch:Partial<ApprovedModelReference>)=>onChange({...draft,...patch});
  const updateSource=(patch:Partial<ReferenceFitmentSource>)=>update({source:{...draft.source,...patch}});
  const updatePart=(index:number,patch:Partial<ReferenceFitmentPart>)=>update({parts:draft.parts.map((p,i)=>i===index?{...p,...patch}:p)});
  const updateDiagram=(patch:Partial<NonNullable<ApprovedModelReference["diagram"]>>)=>{if(diagram)update({diagram:{...diagram,...patch}});};
  function enableDiagram(){if(!diagram)update({diagram:{image:"",sourceTitle:draft.source.title,sourceUrl:draft.source.url,hotspots:[]}});}
  function addPart(){
    if(draft.parts.length>=1024)return;
    update({parts:[...draft.parts,{...emptyPart}]});setSelectedPart(draft.parts.length);setComponentQuery("");setPage(Math.floor(draft.parts.length/16));
  }
  function removePart(index:number){update({parts:draft.parts.filter((_,i)=>i!==index)});setSelectedPart(undefined);setPage(p=>Math.min(p,Math.max(0,Math.ceil((rows.length-1)/16)-1)));}
  function setPin(x:number,y:number){
    if(!diagram||!assembly.trim()||!Number.isFinite(x)||!Number.isFinite(y)||assemblies.length&&!assemblies.includes(assembly))return;
    const pin={assembly:assembly.trim(),x:bounded(x),y:bounded(y)};
    const existing=diagram.hotspots.some(p=>norm(p.assembly)===norm(pin.assembly));
    if(!existing&&diagram.hotspots.length>=200)return;
    updateDiagram({hotspots:existing?diagram.hotspots.map(p=>norm(p.assembly)===norm(pin.assembly)?pin:p):[...diagram.hotspots,pin]});
  }
  function clickDiagram(event:MouseEvent<HTMLImageElement>){
    if(view!=="exploded"||!imageReady||!assembly||busy)return;
    const position=hotspotCoordinates(event.clientX,event.clientY,event.currentTarget.getBoundingClientRect());if(position)setPin(position.x,position.y);
  }
  // Revoke only the replaced file (and all files on unmount). A Blob URL is
  // never inserted into the persisted technical reference.
  useEffect(()=>{const url=localImages.assembled;return()=>{if(url)URL.revokeObjectURL(url);};},[localImages.assembled]);
  useEffect(()=>{const url=localImages.exploded;return()=>{if(url)URL.revokeObjectURL(url);};},[localImages.exploded]);
  useEffect(()=>{setImageReady(false);setImageError("");},[imageSource,view]);
  function loadLocal(file?:File){
    if(!file)return;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>12*1024*1024){setImageError("Choose a PNG, JPEG or WebP image under 12 MB.");return;}
    setImageReady(false);setImageError("");setLocalImages(prev=>({...prev,[view]:URL.createObjectURL(file)}));
  }
  function loadHosted(){
    const url=view==="assembled"?diagram?.assembledImage:diagram?.image;
    if(!url||!safeHttps(url)){setImageError("Enter an authorized HTTPS image URL first.");return;}
    setLocalImages(prev=>({...prev,[view]:undefined}));setRemoteImages(prev=>({...prev,[view]:url}));setImageReady(false);setImageError("");
  }
  function changeImageUrl(value:string,which:"assembled"|"exploded"){
    setRemoteImages(prev=>({...prev,[which]:undefined}));
    if(which==="assembled")updateDiagram({assembledImage:value||undefined});else updateDiagram({image:value});
  }
  return <section className="ei-model-editor" aria-label="Technical model editor">
    <div className="ei-section-head"><div><h2>{draft.model||"New technical model"}</h2><p>Exact model identity and manufacturer-authorized evidence.</p></div><button type="button" className="ei-button primary" onClick={onSave} disabled={!valid||busy||!dirty}><Check size={16}/> Save model</button></div>
    <div className="ei-form-grid four">
      <label>Brand<input value={draft.brand} maxLength={200} onChange={e=>update({brand:e.target.value})} placeholder="Manufacturer"/></label>
      <label>Equipment family<input value={draft.equipmentType} maxLength={200} onChange={e=>update({equipmentType:e.target.value})} placeholder="e.g. Generators"/></label>
      <label>Exact model<input value={draft.model} maxLength={200} onChange={e=>update({model:e.target.value})} placeholder="Model number"/></label>
      <label>Variant / revision<input value={draft.variant||""} maxLength={200} onChange={e=>update({variant:e.target.value||undefined})} placeholder="Blank only if unversioned"/></label>
    </div>
    <details className="ei-evidence" open={!draft.source.title||!draft.source.url||!draft.source.checkedAt}>
      <summary>Source and authorization</summary>
      <div className="ei-form-grid">
        <label>Document title<input value={draft.source.title} maxLength={200} onChange={e=>updateSource({title:e.target.value})}/></label>
        <label>Authorized source URL<input type="url" value={draft.source.url} maxLength={2048} onChange={e=>updateSource({url:e.target.value})} placeholder="https://…"/></label>
        <label>Source type<select value={draft.source.sourceType} onChange={e=>updateSource({sourceType:e.target.value as ReferenceFitmentSource["sourceType"]})}><option value="manufacturer">Manufacturer</option><option value="approved_distributor">Approved distributor</option><option value="trusted_catalogue">Approved technical catalogue</option></select></label>
        <label>Date reviewed<input type="date" value={draft.source.checkedAt} onChange={e=>updateSource({checkedAt:e.target.value})}/></label>
      </div>
    </details>
    <div className="ei-panel">
      <div className="ei-section-head"><div><h3>Components</h3><p>{draft.parts.length} technical records · no stock claims</p></div><button type="button" className="ei-button" disabled={draft.parts.length>=1024||busy} onClick={addPart}><Plus size={16}/> Add component</button></div>
      {draft.parts.length>0&&<><input className="ei-search" aria-label="Filter components" value={componentQuery} placeholder="Filter by assembly, part number or name" onChange={e=>{setComponentQuery(e.target.value);setPage(0);}}/><div className="ei-table-scroll"><table className="ei-table"><thead><tr><th>OEM number</th><th>Component</th><th>Assembly</th><th>Diagram ref</th><th></th></tr></thead><tbody>{rows.slice(page*16,page*16+16).map(({part,index})=><tr key={index} className={selectedPart===index?"selected":""}><td>{part.partNumber||"—"}</td><td>{part.name||"New component"}</td><td>{part.assembly||"—"}</td><td>{part.reference||"—"}</td><td><button type="button" className="ei-text-button" onClick={()=>setSelectedPart(index)}>Edit</button></td></tr>)}</tbody></table></div><div className="ei-page-controls"><span>{rows.length?Math.min(rows.length,page*16+1):0}–{Math.min(rows.length,(page+1)*16)} of {rows.length}</span><button type="button" className="ei-button" disabled={!page} onClick={()=>setPage(p=>p-1)}>Previous</button><button type="button" className="ei-button" disabled={(page+1)*16>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</button></div></>}
      {selected&&selectedPart!==undefined&&<div className="ei-component-edit"><div className="ei-section-head"><h4>Edit component</h4><button type="button" className="ei-text-button danger" onClick={()=>removePart(selectedPart)}><Trash2 size={14}/> Remove</button></div><div className="ei-form-grid"><label>Part name<input maxLength={500} value={selected.name} onChange={e=>updatePart(selectedPart,{name:e.target.value})}/></label><label>OEM part number<input maxLength={200} value={selected.partNumber} onChange={e=>updatePart(selectedPart,{partNumber:e.target.value})}/></label><label>Assembly<input list="ei-assembly-names" maxLength={200} value={selected.assembly} onChange={e=>updatePart(selectedPart,{assembly:e.target.value})}/><datalist id="ei-assembly-names">{assemblies.map(a=><option key={a} value={a}/>)}</datalist></label><label>Diagram reference<input maxLength={200} value={selected.reference||""} onChange={e=>updatePart(selectedPart,{reference:e.target.value||undefined})}/></label><label>Parent OEM number (same assembly)<input maxLength={200} value={selected.parentPartNumber||""} onChange={e=>updatePart(selectedPart,{parentPartNumber:e.target.value||undefined})}/></label></div><button type="button" className="ei-button" onClick={()=>setSelectedPart(undefined)}>Close component editor</button></div>}
      {!draft.parts.length&&<p className="ei-muted">Add the components listed by the approved technical source, or leave a repair-only model without a parts list.</p>}
    </div>
    <div className="ei-panel">
      <div className="ei-section-head"><div><h3>Diagram studio</h3><p>Complete machine for shopping, exploded view for parts and repairs.</p></div>{!diagram?<button type="button" className="ei-button" onClick={enableDiagram}><ImageIcon size={16}/> Add diagram</button>:<button type="button" className="ei-text-button danger" onClick={()=>{update({diagram:undefined});setLocalImages({});setRemoteImages({});}}>Remove diagram</button>}</div>
      {diagram&&<>
        <div className="ei-form-grid"><label>Approved assembled image URL<input type="url" maxLength={2048} value={diagram.assembledImage||""} onChange={e=>changeImageUrl(e.target.value,"assembled")} placeholder="https://…"/></label><label>Approved exploded image URL<input type="url" maxLength={2048} value={diagram.image} onChange={e=>changeImageUrl(e.target.value,"exploded")} placeholder="https://…"/></label><label>Diagram source title<input maxLength={200} value={diagram.sourceTitle} onChange={e=>updateDiagram({sourceTitle:e.target.value})}/></label><label>Diagram evidence URL<input type="url" maxLength={2048} value={diagram.sourceUrl} onChange={e=>updateDiagram({sourceUrl:e.target.value})}/></label></div>
        <div className="ei-segmented" aria-label="Machine view"><button type="button" aria-pressed={view==="assembled"} onClick={()=>setView("assembled")}><Maximize2 size={15}/> Complete machine</button><button type="button" aria-pressed={view==="exploded"} onClick={()=>setView("exploded")}><Layers size={15}/> Exploded view</button></div>
        <div className="ei-diagram-tools"><label className="ei-button file"><Upload size={15}/> Import image for placement<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{loadLocal(e.target.files?.[0]);e.currentTarget.value="";}}/></label><button type="button" className="ei-button" onClick={loadHosted}>Load approved URL</button></div>
        <div className="ei-diagram-grid"><div>
          <div className="ei-stage">{imageSource?<div className="ei-stage-image"><img src={imageSource} referrerPolicy="no-referrer" alt={view==="assembled"?"Complete machine placement preview":"Exploded diagram placement preview"} onClick={clickDiagram} onLoad={()=>setImageReady(true)} onError={()=>{setImageReady(false);setImageError("Image could not be opened. Check the file or approved URL.");}} draggable={false}/>{view==="exploded"&&imageReady&&diagram.hotspots.map((pin,i)=><button key={pin.assembly} type="button" className={"ei-pin"+(assembly===pin.assembly?" active":"")} style={{left:pin.x+"%",top:pin.y+"%"}} title={pin.assembly} aria-label={"Select "+pin.assembly+" hotspot"} onClick={()=>setAssembly(pin.assembly)}>{i+1}</button>)}</div>:<div className="ei-image-empty"><ImageIcon size={36}/><strong>{view==="assembled"?"Complete machine":"Exploded diagram"}</strong><span>Import a local image or load the approved URL.</span></div>}</div>
          {imageError&&<p role="alert" className="ei-error">{imageError}</p>}<p className="ei-muted">Local images are placement previews only. Use the identical authorized hosted image before exporting the review.</p>
        </div><aside className="ei-hotspots">
          <h4>Assembly hotspots</h4><p>Choose an assembly, then click the exploded image or enter coordinates.</p>
          <label>Assembly{assemblies.length?<select value={assembly} onChange={e=>setAssembly(e.target.value)}><option value="">Select assembly</option>{assemblies.map(a=><option key={a}>{a}</option>)}</select>:<input maxLength={200} value={assembly} onChange={e=>setAssembly(e.target.value)} placeholder="Exact source assembly name"/>}</label>
          <div className="ei-form-grid"><label>X (%)<input type="number" min={0} max={100} step={0.1} value={selectedPin?.x??50} onChange={e=>{if(e.target.value)setPin(Number(e.target.value),selectedPin?.y??50);}} disabled={!assembly}/></label><label>Y (%)<input type="number" min={0} max={100} step={0.1} value={selectedPin?.y??50} onChange={e=>{if(e.target.value)setPin(selectedPin?.x??50,Number(e.target.value));}} disabled={!assembly}/></label></div>
          <button type="button" className="ei-button" disabled={!assembly} onClick={()=>setPin(selectedPin?.x??50,selectedPin?.y??50)}>Place / update hotspot</button>
          <ul>{diagram.hotspots.map(pin=><li key={pin.assembly}><button type="button" className="ei-text-button" onClick={()=>setAssembly(pin.assembly)}>{pin.assembly}</button><button type="button" className="ei-icon-button" aria-label={"Remove "+pin.assembly} onClick={()=>updateDiagram({hotspots:diagram.hotspots.filter(p=>p.assembly!==pin.assembly)})}><Trash2 size={14}/></button></li>)}</ul>
        </aside></div>
      </>}
    </div>
    <div className="ei-save-row"><span role="status" className={valid?"ei-ok":"ei-muted"}>{valid?"Model structure verified.":"Complete identity and source; resolve duplicate OEMs, parent links and diagram coordinates before saving."}</span><button type="button" className="ei-button" onClick={onDiscard}>Cancel edit</button><button type="button" className="ei-button primary" disabled={!valid||busy||!dirty} onClick={onSave}>Save model</button></div>
  </section>;
}
