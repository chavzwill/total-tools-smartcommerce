// Shared provider and gateway validation. Reference records never carry commerce facts.
const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const label=(v,max=200)=>typeof v==="string"&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const fields=(v,allowed)=>object(v)&&Object.keys(v).every(k=>allowed.includes(k));
const field=v=>label(v)&&!v.includes("::");
const norm=v=>v.trim().toLowerCase().replace(/\s+/g," ");
export function exactModelKey(brand,family,model,variant=""){
  return field(brand)&&field(family)&&field(model)&&(variant===""||field(variant))?[brand,family,model,variant].map(norm).join("::"):undefined;
}
const url=v=>{if(!label(v,2048))return false;try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&Boolean(u.hostname);}catch{return false;}};
const date=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const source=v=>fields(v,["title","url","sourceType","checkedAt"])&&label(v.title)&&url(v.url)&&["manufacturer","approved_distributor","trusted_catalogue"].includes(v.sourceType)&&date(v.checkedAt);
const optional=(v,check)=>v===undefined||check(v);
const ratio=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100;
const diagram=(v,assemblies)=>fields(v,["image","assembledImage","sourceTitle","sourceUrl","hotspots"])&&url(v.image)&&optional(v.assembledImage,url)&&label(v.sourceTitle)&&url(v.sourceUrl)&&Array.isArray(v.hotspots)&&v.hotspots.length<=200&&v.hotspots.every(h=>fields(h,["assembly","x","y"])&&label(h.assembly)&&ratio(h.x)&&ratio(h.y)&&(!assemblies.size||assemblies.has(h.assembly)))&&new Set(v.hotspots.map(h=>norm(h.assembly))).size===v.hotspots.length;
/** Validate an exact, approved model-level technical graph, not a SKU or stock record. */
export function validateModelReference(v,expectedKey){
  if(!fields(v,["brand","equipmentType","model","variant","source","parts","diagram"])||v.variant!==undefined&&v.variant!==""&&!field(v.variant)||!source(v.source)||!Array.isArray(v.parts)||v.parts.length>1024)return undefined;
  const key=exactModelKey(v.brand,v.equipmentType,v.model,v.variant??"");
  if(!key||expectedKey!==undefined&&key!==expectedKey)return undefined;
  const ids=new Map(),assemblies=new Map();
  for(const p of v.parts){
    if(!fields(p,["partNumber","name","assembly","reference","parentPartNumber","source"])||!field(p.partNumber)||!label(p.name,500)||!label(p.assembly)||!optional(p.reference,label)||!optional(p.parentPartNumber,field)||!optional(p.source,source))return undefined;
    const a=norm(p.assembly),id=a+"\u0000"+norm(p.partNumber);
    if(ids.has(id)||assemblies.has(a)&&assemblies.get(a)!==p.assembly)return undefined;
    assemblies.set(a,p.assembly);ids.set(id,p);
  }
  // Validate parent links within the same assembly. No dangling or cyclic trees.
  for(const [id,p] of ids){
    const visited=new Set([id]);let next=p;
    while(next.parentPartNumber){
      const parent=norm(next.assembly)+"\u0000"+norm(next.parentPartNumber);
      if(visited.has(parent)||!ids.has(parent))return undefined;
      visited.add(parent);next=ids.get(parent);
    }
  }
  if(!optional(v.diagram,d=>diagram(d,new Set(assemblies.values()))))return undefined;
  // Bound result to leave room for the commercial closure in transport.
  if(new TextEncoder().encode(JSON.stringify(v)).length>750000)return undefined;
  // Only a narrow schema is permitted; clone so the approved graph is not mutable through the caller.
  return structuredClone(v);
}

/** A directory row is technical evidence only; it cannot represent a sellable SKU. */
export function validateModelSummary(v){
  if(!fields(v,["modelKey","brand","equipmentType","model","variant","componentCount","diagramAvailable","assembledImage"])||v.variant!==undefined&&v.variant!==""&&!field(v.variant)||exactModelKey(v.brand,v.equipmentType,v.model,v.variant??"")!==v.modelKey||typeof v.modelKey!=="string"||!Number.isInteger(v.componentCount)||v.componentCount<0||v.componentCount>1024||typeof v.diagramAvailable!=="boolean"||!optional(v.assembledImage,url)||v.assembledImage!==undefined&&!v.diagramAvailable)return undefined;
  return structuredClone(v);
}
