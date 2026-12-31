import type { CommerceProduct, EquipmentDiagramEvidence } from "../platform/contracts";
import type { PosAdapterContext } from "../platform/posAdapter";

/** A merchant-reviewed, versioned enrichment overlay. It cannot create POS
 * products, override commercial facts, promise stock, or confer rental authority. */
export type EquipmentIntelligenceEntry = {
  productId:string; sku:string; kind:"machine"|"part"; brand:string; family:string;
  model?:string; variant?:string; oemPartNumber?:string; compatibleModels?:string[];
  assembly?:string; parentPartNumber?:string; reference?:string; repairable?:boolean;
  sourceTitle:string; sourceUrl:string; diagram?:EquipmentDiagramEvidence;
};
export type EquipmentIntelligenceManifest = {
  schemaVersion:1; revision:string; businessAccountId:string; providerId:string;
  entries:EquipmentIntelligenceEntry[];
};
type ManifestIndex={businessAccountId:string;providerId:string;revision:string;entries:ReadonlyMap<string,EquipmentIntelligenceEntry>};
type ParseResult={ok:true;manifest?:ManifestIndex}|{ok:false;reason:string};
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const label=(v:unknown,max=200):v is string=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const https=(v:unknown):v is string=>{
  if(!label(v,2048))return false;
  try {const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&Boolean(u.hostname);}catch{return false;}
};
const norm=(v:string)=>v.trim().toLowerCase().replace(/\s+/g," ");
const optional=(v:unknown,check:(v:unknown)=>boolean)=>v===undefined||check(v);
const knownKeys=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));

function validDiagram(value:unknown):value is EquipmentDiagramEvidence {
  if(!object(value)||!knownKeys(value,["image","assembledImage","sourceTitle","sourceUrl","hotspots"]))return false;
  return https(value.image)&&optional(value.assembledImage,https)&&label(value.sourceTitle)&&https(value.sourceUrl)&&Array.isArray(value.hotspots)&&value.hotspots.length<=200&&
    value.hotspots.every(h=>object(h)&&knownKeys(h,["assembly","x","y"])&&label(h.assembly)&&typeof h.x==="number"&&Number.isFinite(h.x)&&h.x>=0&&h.x<=100&&typeof h.y==="number"&&Number.isFinite(h.y)&&h.y>=0&&h.y<=100)&&
    new Set(value.hotspots.map(h=>norm(h.assembly))).size===value.hotspots.length;
}
function validEntry(v:unknown):v is EquipmentIntelligenceEntry {
  if(!object(v)||!knownKeys(v,["productId","sku","kind","brand","family","model","variant","oemPartNumber","compatibleModels","assembly","parentPartNumber","reference","repairable","sourceTitle","sourceUrl","diagram"]))return false;
  if(!label(v.productId)||!label(v.sku)||!label(v.brand)||!label(v.family)||!label(v.sourceTitle)||!https(v.sourceUrl))return false;
  if(![v.variant,v.model,v.oemPartNumber,v.assembly,v.parentPartNumber,v.reference].every(x=>optional(x,label))||!optional(v.repairable,x=>typeof x==="boolean")||!optional(v.diagram,validDiagram))return false;
  if(v.kind==="machine")return label(v.model)&&v.oemPartNumber===undefined&&v.compatibleModels===undefined&&v.assembly===undefined&&v.parentPartNumber===undefined&&v.reference===undefined;
  if(v.kind!=="part"||v.model!==undefined||v.diagram!==undefined||v.repairable!==undefined||!label(v.oemPartNumber))return false;
  return Array.isArray(v.compatibleModels)&&v.compatibleModels.length>0&&v.compatibleModels.length<=100&&v.compatibleModels.every(x=>label(x))&&new Set(v.compatibleModels.map(norm)).size===v.compatibleModels.length&&label(v.assembly);
}

/** No partial acceptance of an ambiguous or malformed manifest. Empty config
 * is intentional: the customer catalogue remains the source of truth. */
export function parseEquipmentIntelligence(raw:unknown):ParseResult {
  if(raw===undefined||raw===null||raw==="")return {ok:true};
  if(typeof raw!=="string"||raw.length>5_000_000)return {ok:false,reason:"invalid_manifest_size"};
  let v:unknown;try{v=JSON.parse(raw);}catch{return {ok:false,reason:"invalid_manifest_json"};}
  if(!object(v)||!knownKeys(v,["schemaVersion","revision","businessAccountId","providerId","entries"])||v.schemaVersion!==1||!label(v.revision)||!label(v.businessAccountId)||!label(v.providerId)||!Array.isArray(v.entries)||v.entries.length>20000)return {ok:false,reason:"invalid_manifest_schema"};
  const entries=new Map<string,EquipmentIntelligenceEntry>();
  for(const entry of v.entries){
    if(!validEntry(entry))return {ok:false,reason:"invalid_manifest_entry"};
    if(entries.has(entry.productId))return {ok:false,reason:"duplicate_product_identity"};
    entries.set(entry.productId,entry);
  }
  return {ok:true,manifest:{businessAccountId:v.businessAccountId,providerId:v.providerId,revision:v.revision,entries}};
}

const aliases:Record<string,string[]>={
  Brand:["brand","manufacturer","make"],"Equipment Family":["equipment family","equipment type","machine family","machine type"],
  Model:["model","equipment model","machine model"],"Model Variant":["model variant","variant","revision","equipment revision"],
  "Manufacturer Part Number":["oem part number","manufacturer part number","part number","mpn"],
  "Compatible Models":["compatible models","compatible model","fits models","fits model","equipment models","machine models","model compatibility"],
  Assembly:["assembly","assembly group","parts group","part group","system","component group"],
  "Parent Part Number":["parent part number","parent oem part number","parent part","parent component"],
  "Diagram Reference":["diagram reference","reference","position","illustration reference"],"Item Type":["item type","product type","record type","catalog type","producttype"],
};
const canonical=(value:string,key:string)=>{
  if(key==="Compatible Models")return value.split(/[\n,;|]+/).map(norm).filter(Boolean).sort().join("|");
  if(key==="Item Type"){
    if(["machine","equipment","tool"].includes(norm(value)))return "machine";
    if(["part","spare","replacement","component","assembly","spare part","replacement part","spare parts"].includes(norm(value)))return "part";
  }
  return norm(value);
};
export function applyEquipmentIntelligence(product:CommerceProduct,context:PosAdapterContext,manifest?:ManifestIndex):CommerceProduct {
  if(!manifest||context.businessAccountId!==manifest.businessAccountId||product.businessAccountId!==manifest.businessAccountId||context.providerId!==manifest.providerId||!product.active)return product;
  const entry=manifest.entries.get(String(product.id));
  if(!entry||product.sku!==entry.sku)return product;
  const attrs=product.attributes||{};
  if(Object.entries(attrs).some(([k,v])=>aliases["Item Type"].includes(norm(k))&&norm(String(v??""))==="service"))return {...product,metadata:{...product.metadata,equipmentIntelligenceStatus:"conflict"}};
  // Any explicit contradictory identity stops the entire overlay, including
  // diagram, hotspot and service metadata. Do not silently reclassify stock.
  const proposed:Record<string,string>=entry.kind==="machine"?
    {Brand:entry.brand,"Equipment Family":entry.family,Model:entry.model!,"Item Type":"machine"}:
    {Brand:entry.brand,"Equipment Family":entry.family,"Manufacturer Part Number":entry.oemPartNumber!,"Compatible Models":entry.compatibleModels!.join("; "),Assembly:entry.assembly!,"Item Type":"part"};
  if(entry.variant)proposed["Model Variant"]=entry.variant;
  if(entry.parentPartNumber)proposed["Parent Part Number"]=entry.parentPartNumber;
  if(entry.reference)proposed["Diagram Reference"]=entry.reference;
  if(product.brand&&norm(product.brand)!==norm(entry.brand))return {...product,metadata:{...product.metadata,equipmentIntelligenceStatus:"conflict"}};
  // A model's own OEM number and a part's own model number are not fitment.
  if(entry.kind==="machine"&&Object.entries(attrs).some(([key,val])=>aliases["Manufacturer Part Number"].includes(norm(key))&&String(val??"").trim()))return {...product,metadata:{...product.metadata,equipmentIntelligenceStatus:"conflict"}};
  for(const [key,value] of Object.entries(proposed)){
    const existing=Object.entries(attrs).filter(([k,v])=>aliases[key]?.includes(norm(k))&&String(v??"").trim()).map(([,v])=>String(v));
    // A generic provider product type is not a contradictory equipment type.
    const comparable=key==="Item Type"?existing.filter(x=>["machine","part"].includes(canonical(x,key))):existing;
    if(comparable.some(x=>canonical(x,key)!==canonical(value,key)))return {...product,metadata:{...product.metadata,equipmentIntelligenceStatus:"conflict"}};
  }
  // Copy only whitelisted metadata; POS remains authority for prices, stock,
  // purchasability and rental assets. Explicit POS repair denial is a veto.
  return {...product,brand:product.brand||entry.brand,attributes:{...attrs,...proposed},
    repairable:product.repairable===false||entry.repairable===false?false:product.repairable??entry.repairable,
    ...(entry.diagram?{equipmentDiagram:entry.diagram}:{}),
    metadata:{...product.metadata,equipmentIntelligenceStatus:"approved",equipmentIntelligenceRevision:manifest.revision,equipmentIntelligenceSource:entry.sourceUrl,equipmentIntelligenceSourceTitle:entry.sourceTitle}};
}
