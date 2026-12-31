import {validateModelReference,validateModelSummary,type ModelReferenceSummary} from "../lib/modelReference.mjs";
import type { CommerceProduct, InventoryAvailability, PlatformApiResult, PlatformPage, RentalAsset, RentalRatePlan } from "../platform/contracts";
import type { PosAdapterContext, ProductSearchQuery, RentalAssetQuery, RentalAvailabilityQuery } from "../platform/posAdapter";
import type { RepairType } from "../types";

type RecordValue=Record<string,unknown>;
const record=(value:unknown):RecordValue|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as RecordValue:undefined;
const label=(v:unknown,max=200):v is string=>typeof v==="string"&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
const id=(v:unknown):v is string=>label(v,200);
const token=(v:unknown):v is string=>label(v,512)&&/^[A-Za-z0-9._~=-]+$/.test(v);
const whole=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const nonNegative=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const nonNegativeOrMissing=(v:unknown)=>v===undefined||nonNegative(v);
const parsedWhole=(v:unknown,min:number,max:number)=>typeof v==="string"&&/^\d+$/.test(v)&&whole(Number(v),min,max)?Number(v):whole(v,min,max)?v:undefined;
const fail=<T>(code:string,message:string):PlatformApiResult<T>=>({success:false,error:{code,message,retryable:false}});
const invalid=<T>()=>fail<T>("INDEXED_PROVIDER_EVIDENCE_INVALID","The provider did not return a valid, correctly scoped response.");
const safeScope=(v:unknown)=>v===undefined||id(v);
const sameScope=(actual:unknown,expected:RecordValue)=>{
  const obj=record(actual);
  return Boolean(obj&&Object.keys(obj).length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>Object.hasOwn(obj,k)&&obj[k]===v));
};
const scopeFor=(context:PosAdapterContext)=>({businessAccountId:context.businessAccountId,providerId:context.providerId});
const validContext=(context:PosAdapterContext)=>id(context.businessAccountId)&&id(context.providerId);

export type IndexedCatalogueQuery={pageSize:number;equipmentKind?:"machine"|"part";search?:string;categoryId?:string;brand?:string;branchId?:string;sku?:string;barcode?:string;rentable?:true;sort:"best"|"name";cursor?:string;snapshotRevision?:string};
export function normalizeIndexedCatalogueQuery(query:ProductSearchQuery):IndexedCatalogueQuery|undefined{
  const size=query.pageSize===undefined?24:parsedWhole(query.pageSize,1,48);
  const sort=query.sort??"best";
  if(!size||!["best","name"].includes(sort)||!safeScope(query.categoryId)||!safeScope(query.brand)||!safeScope(query.branchId)||!safeScope(query.sku)||!safeScope(query.barcode)||query.includeInactive!==undefined||query.tags!==undefined||query.page!==undefined||query.metadata!==undefined)return;
  if(query.fitmentProductId!==undefined||query.fitmentModelKey!==undefined||query.equipmentKind!==undefined&&!["machine","part"].includes(query.equipmentKind))return;
  if(query.search!==undefined&&!label(query.search,300))return;
  if(Boolean(query.cursor)!==Boolean(query.snapshotRevision)||query.cursor!==undefined&&!token(query.cursor)||query.snapshotRevision!==undefined&&!token(query.snapshotRevision))return;
  const rent=query.rentable as unknown;
  if(rent!==undefined&&rent!==true&&rent!=="true")return;
  return {pageSize:size,sort,...(query.equipmentKind?{equipmentKind:query.equipmentKind}:{}),...(query.search?{search:query.search}:{}),...(query.categoryId?{categoryId:query.categoryId}:{}),...(query.brand?{brand:query.brand}:{}),...(query.branchId?{branchId:query.branchId}:{}),...(query.sku?{sku:query.sku}:{}),...(query.barcode?{barcode:query.barcode}:{}),...(rent?{rentable:true}:{}),...(query.cursor?{cursor:query.cursor,snapshotRevision:query.snapshotRevision}: {})};
}
export function indexedCatalogueScope(context:PosAdapterContext,query:IndexedCatalogueQuery){
  return {...scopeFor(context),...query};
}
export function parseIndexedCataloguePage(payload:unknown,context:PosAdapterContext,query:IndexedCatalogueQuery,mapProduct:(row:RecordValue)=>CommerceProduct|undefined):PlatformApiResult<PlatformPage<CommerceProduct>>{
  const envelope=record(payload);
  if(!validContext(context)||!envelope||envelope.schemaVersion!==1||!sameScope(envelope.scope,indexedCatalogueScope(context,query))||!token(envelope.snapshotRevision)||query.snapshotRevision&&query.snapshotRevision!==envelope.snapshotRevision||!Array.isArray(envelope.items)||envelope.items.length>query.pageSize||typeof envelope.hasNextPage!=="boolean"||envelope.hasNextPage&&(!token(envelope.nextCursor)||envelope.nextCursor===query.cursor||envelope.items.length===0)||!envelope.hasNextPage&&envelope.nextCursor!==undefined)return invalid();
  if(envelope.total!==undefined&&(!whole(envelope.total,envelope.items.length,Number.MAX_SAFE_INTEGER)||envelope.hasNextPage&&envelope.total===envelope.items.length))return invalid();
  const seen=new Set<string>(),items:CommerceProduct[]=[];
  for(const value of envelope.items){
    const row=record(value);
    // Native mode never assumes the legacy default of "active/published".
    if(!row||!id(row.id)||!id(row.sku)||!label(row.name,500)||![true,1].includes(row.active as boolean|number)||![true,1].includes(row.online_available as boolean|number)||(query.branchId?row.branch_id!==query.branchId:row.branch_id!==undefined)||query.categoryId&&row.category_id!==query.categoryId||query.sku&&row.sku!==query.sku||query.barcode&&row.barcode!==query.barcode||seen.has(row.id))return invalid();
    const mapped=mapProduct(row);
    if(!mapped||mapped.id!==row.id||mapped.businessAccountId!==context.businessAccountId||mapped.active!==true||query.brand&&mapped.brand!==query.brand||query.rentable&&mapped.rentable!==true||query.equipmentKind&&row.equipment_kind!==query.equipmentKind)return invalid();
    seen.add(row.id);
    // A published index revision proves discovery membership, not live stock.
    // Every physical-branch stock claim must come from a fresh exact lookup.
    const {branchStockId:_branchStockId,branchStockQty:_branchStockQty,branchMinStock:_branchMinStock,...metadata}=mapped.metadata||{};
    items.push({...mapped,metadata:{...metadata,indexedCatalogueRevision:envelope.snapshotRevision,indexedCataloguePrice:true,...(query.equipmentKind?{equipmentKind:query.equipmentKind}:{})}});
  }
  return {success:true,data:{items,hasNextPage:envelope.hasNextPage,nextCursor:envelope.nextCursor as string|undefined,snapshotRevision:envelope.snapshotRevision,discoveryMode:"indexed-v1",pageSize:query.pageSize,total:envelope.total as number|undefined}};
}

const rentalStatuses=new Set(["available","reserved","rented","maintenance","retired","unavailable","unknown"]);
export function normalizeRentalFleetQuery(query:RentalAssetQuery={}){
  const page=query.page===undefined?1:parsedWhole(query.page,1,10000);
  const pageSize=query.pageSize===undefined?48:parsedWhole(query.pageSize,1,200);
  if(!page||!pageSize||!safeScope(query.productId)||!safeScope(query.branchId)||query.status!==undefined&&!rentalStatuses.has(query.status)||query.cursor!==undefined&&!token(query.cursor)||query.startDate!==undefined||query.endDate!==undefined||query.metadata!==undefined)return;
  return {page,pageSize,...(query.productId?{productId:query.productId}:{}),...(query.branchId?{branchId:query.branchId}:{}),...(query.status?{status:query.status}:{}),...(query.cursor?{cursor:query.cursor}:{})};
}
function mapRate(value:unknown,assetId:string):RentalRatePlan|undefined{
  const r=record(value);if(!r||typeof r.currency!=="string"||! /^[A-Z]{3}$/.test(r.currency)||r.rentalAssetId!==undefined&&r.rentalAssetId!==assetId||!["dailyRate","weeklyRate","monthlyRate","depositAmount","minimumDurationHours","maximumDurationHours"].every(k=>nonNegativeOrMissing(r[k]))||r.minimumDurationHours!==undefined&&r.maximumDurationHours!==undefined&&Number(r.minimumDurationHours)>Number(r.maximumDurationHours))return;
  return {rentalAssetId:assetId,currency:r.currency,...Object.fromEntries(["dailyRate","weeklyRate","monthlyRate","depositAmount","minimumDurationHours","maximumDurationHours"].filter(k=>r[k]!==undefined).map(k=>[k,r[k]])),...(typeof r.taxInclusive==="boolean"?{taxInclusive:r.taxInclusive}:{})};
}
function mapRentalAsset(value:unknown,context:PosAdapterContext):RentalAsset|undefined{
  const obj=record(value);
  if(!obj||!id(obj.id)||!id(obj.productId)||!id(obj.branchId)||!label(obj.name,500)||typeof obj.status!=="string"||!rentalStatuses.has(obj.status)||obj.published!==true||!Array.isArray(obj.ratePlans)||obj.ratePlans.length>1)return;
  const rates=obj.ratePlans.map(r=>mapRate(r,obj.id as string));
  if(rates.some(r=>!r)||new Set(rates.map(r=>r?.currency)).size>1)return;
  // Do not pass internal asset tags, serials, customers, notes or arbitrary metadata through a public API.
  return {id:obj.id,businessAccountId:context.businessAccountId,productId:obj.productId,branchId:obj.branchId,name:obj.name,status:obj.status,ratePlans:rates as RentalRatePlan[],metadata:{source:"provider-service-v1",availabilityNotDateVerified:true}};
}
export function serviceScope<T extends Record<string,string|number|boolean|undefined>>(context:PosAdapterContext,query:T){return {...scopeFor(context),...query};}
export function parseRentalFleet(payload:unknown,context:PosAdapterContext,query:NonNullable<ReturnType<typeof normalizeRentalFleetQuery>>):PlatformApiResult<PlatformPage<RentalAsset>>{
  const e=record(payload);
  if(!validContext(context)||!e||e.schemaVersion!==1||!sameScope(e.scope,serviceScope(context,query))||!Array.isArray(e.items)||e.items.length>query.pageSize||typeof e.hasNextPage!=="boolean"||e.hasNextPage&&(!token(e.nextCursor)||e.nextCursor===query.cursor||!e.items.length)||!e.hasNextPage&&e.nextCursor!==undefined||e.total!==undefined&&!whole(e.total,e.items.length,Number.MAX_SAFE_INTEGER))return invalid();
  const seen=new Set<string>(),items:RentalAsset[]=[];
  for(const row of e.items){const asset=mapRentalAsset(row,context);if(!asset||seen.has(asset.id)||query.branchId&&asset.branchId!==query.branchId||query.productId&&asset.productId!==query.productId||query.status&&asset.status!==query.status)return invalid();seen.add(asset.id);items.push(asset);}
  return {success:true,data:{items,page:query.page,pageSize:query.pageSize,hasNextPage:e.hasNextPage,nextCursor:e.nextCursor as string|undefined,total:e.total as number|undefined}};
}
export function parseRentalAssetDetail(payload:unknown,context:PosAdapterContext,rentalAssetId:string):PlatformApiResult<RentalAsset>{
  const e=record(payload);
  if(!validContext(context)||!id(rentalAssetId)||!e||e.schemaVersion!==1||!sameScope(e.scope,serviceScope(context,{rentalAssetId})))return invalid();
  const asset=mapRentalAsset(e.asset,context);
  return asset?.id===rentalAssetId?{success:true,data:asset}:invalid();
}
// Rental windows use canonical calendar dates or UTC instants, never inferred from an asset's current status.
function dateValue(v:unknown):v is string{
  if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(v))return false;
  const t=Date.parse(v);if(!Number.isFinite(t))return false;
  const canon=new Date(t).toISOString();return v.length===10?canon.slice(0,10)===v:canon===v||canon.replace(".000Z","Z")===v;
}
export function normalizeRentalWindow(query:RentalAvailabilityQuery){
  const quantity=query.quantity===undefined?1:parsedWhole(query.quantity,1,999);
  if(!quantity||!id(query.branchId)||!id(query.productId)||!safeScope(query.rentalAssetId)||!dateValue(query.startDate)||!dateValue(query.endDate)||Date.parse(query.endDate)<=Date.parse(query.startDate)||Date.parse(query.endDate)-Date.parse(query.startDate)>366*86400000)return;
  // Customer eligibility is handled by authorized reservation/verification workflow, not public calendar lookup.
  return {productId:query.productId,branchId:query.branchId,startDate:query.startDate,endDate:query.endDate,quantity,...(query.rentalAssetId?{rentalAssetId:query.rentalAssetId}:{})};
}
export function parseRentalWindow(payload:unknown,context:PosAdapterContext,query:NonNullable<ReturnType<typeof normalizeRentalWindow>>,nowMs=Date.now()):PlatformApiResult<InventoryAvailability[]>{
  const e=record(payload),a=record(e?.availability);
  if(!validContext(context)||!e||e.schemaVersion!==1||!sameScope(e.scope,serviceScope(context,query))||!a||a.productId!==query.productId||a.branchId!==query.branchId||a.rentalAssetId!==query.rentalAssetId||!whole(a.quantityAvailable,0,1000000)||query.rentalAssetId&&a.quantityAvailable>1||!dateValue(e.checkedAt)||e.checkedAt.length===10||Math.abs(nowMs-Date.parse(e.checkedAt))>120000||a.status!==(a.quantityAvailable>0?"in_stock":"out_of_stock"))return invalid();
  return {success:true,data:[{productId:query.productId,branchId:query.branchId,status:a.status as string,quantityAvailable:a.quantityAvailable,metadata:{source:"provider-service-v1",liveVerified:true,rentalAssetId:query.rentalAssetId??null,startDate:query.startDate,endDate:query.endDate,quantityRequested:query.quantity,checkedAt:e.checkedAt,reservationConfirmed:false}}]};
}
export function parseRepairCatalogue(payload:unknown,context:PosAdapterContext):PlatformApiResult<PlatformPage<RepairType>>{
  const e=record(payload);
  if(!validContext(context)||!e||e.schemaVersion!==1||!sameScope(e.scope,scopeFor(context))||!Array.isArray(e.items)||e.items.length>1000||e.hasNextPage!==false)return invalid();
  const seen=new Set<string>(),items:RepairType[]=[];
  for(const value of e.items){
    const r=record(value);
    if(!r||!id(r.id)||seen.has(r.id)||r.published!==true||!label(r.toolType)||!Array.isArray(r.commonIssues)||r.commonIssues.length>30||!r.commonIssues.every(s=>label(s,300))||!nonNegative(r.startingPrice)||!label(r.turnaround)||r.currency!=="JMD")return invalid();
    seen.add(r.id);items.push({id:r.id,toolType:r.toolType,commonIssues:r.commonIssues,startingPrice:r.startingPrice,turnaround:r.turnaround});
  }
  return {success:true,data:{items,hasNextPage:false,total:items.length}};
}
export const unsupportedIndexed=()=>fail<PlatformPage<CommerceProduct>>("INDEXED_CATALOGUE_NOT_CONFIGURED","Indexed catalogue discovery is not enabled for this provider.");
export const invalidProviderQuery=<T>()=>fail<T>("INVALID_PROVIDER_QUERY","The provider request contains invalid or unsupported discovery parameters.");

// Strict canonical model key. Empty variant is distinct from every named variant.
const fitmentNorm=(value:string)=>value.trim().toLowerCase().replace(/\s+/g," ");
const fitmentField=(value:unknown):value is string=>label(value,200)&&!value.includes("::");
const fitmentKey=(brand:unknown,family:unknown,model:unknown,variant:unknown="")=>
  fitmentField(brand)&&fitmentField(family)&&fitmentField(model)&&(variant===""||fitmentField(variant))?[brand,family,model,variant].map(v=>fitmentNorm(v as string)).join("::"):undefined;
const validFitmentKey=(key:unknown):key is string=>{
  if(typeof key!=="string"||key.length>806)return false;
  const [brand,family,model,variant,...rest]=key.split("::");
  return rest.length===0&&variant!==undefined&&fitmentKey(brand,family,model,variant)===key;
};
export function normalizeEquipmentFitmentQuery(q:ProductSearchQuery){
  if(Object.keys(q).some(k=>!["discoveryMode","fitmentProductId","fitmentModelKey"].includes(k)))return;
  if(Boolean(q.fitmentProductId)===Boolean(q.fitmentModelKey)||q.fitmentProductId!==undefined&&!id(q.fitmentProductId)||q.fitmentModelKey!==undefined&&!validFitmentKey(q.fitmentModelKey))return;
  return q.fitmentProductId?{fitmentProductId:q.fitmentProductId}:{fitmentModelKey:q.fitmentModelKey!};
}
type FitmentQuery=NonNullable<ReturnType<typeof normalizeEquipmentFitmentQuery>>;
const compatibleList=(v:unknown)=>typeof v==="string"?v.split(/[,;|\n]+/).map(x=>x.trim()).filter(Boolean):[];
export function parseEquipmentFitment(payload:unknown,context:PosAdapterContext,query:FitmentQuery,mapProduct:(row:RecordValue)=>CommerceProduct|undefined):PlatformApiResult<PlatformPage<CommerceProduct>>{
  const e=record(payload);
  if(!validContext(context)||!e||e.schemaVersion!==1||!sameScope(e.scope,serviceScope(context,query))||!token(e.snapshotRevision)||e.complete!==true||!(e.modelKey===null||validFitmentKey(e.modelKey))||query.fitmentModelKey&&e.modelKey!==query.fitmentModelKey||!Array.isArray(e.items)||e.items.length>512||!Array.isArray(e.oemClaims)||e.oemClaims.length>512)return invalid();
  const reference=e.referenceModel===undefined?undefined:typeof e.modelKey==="string"?validateModelReference(e.referenceModel,e.modelKey):undefined;
  if(e.referenceModel!==undefined&&!reference)return invalid();
  const claims=new Map<string,number>();
  for(const value of e.oemClaims){
    const c=record(value);
    if(!c||!fitmentField(c.brand)||!fitmentField(c.partNumber)||!whole(c.count,1,Number.MAX_SAFE_INTEGER))return invalid();
    const key=fitmentNorm(c.brand)+"::"+fitmentNorm(c.partNumber);
    if(claims.has(key))return invalid();claims.set(key,c.count);
  }
  const seen=new Set<string>(),used=new Map<string,number>(),items:CommerceProduct[]=[];
  let rootFound=false;
  for(const value of e.items){
    const row=record(value);
    if(!row||!id(row.id)||!id(row.sku)||!label(row.name,500)||seen.has(row.id)||row.branch_id!==undefined||![true,1].includes(row.active as boolean|number)||![true,1].includes(row.online_available as boolean|number)||!["machine","part"].includes(String(row.equipment_kind)))return invalid();
    const mapped=mapProduct(row);
    if(!mapped||mapped.id!==row.id||mapped.businessAccountId!==context.businessAccountId||!mapped.active||mapped.metadata?.equipmentIntelligenceStatus==="conflict")return invalid();
    const a=mapped.attributes||{},brand=a.Brand,family=a["Equipment Family"],variant=a["Model Variant"]??"";
    const machine=row.equipment_kind==="machine";
    if(machine){
      if(fitmentKey(row.brand_name,row.equipment_family,row.model_number,row.model_variant??"")!==(e.modelKey??undefined))return invalid();
      if(a["Manufacturer Part Number"]||a["Compatible Models"]||a["Item Type"]!=="machine"||fitmentKey(brand,family,a.Model,variant)!==(e.modelKey??undefined))return invalid();
      if(row.id===query.fitmentProductId)rootFound=true;
    }else{
      if(!e.modelKey||!fitmentField(row.brand_name)||!fitmentField(row.manufacturer_part_number)||!fitmentField(brand)||fitmentNorm(row.brand_name)!==fitmentNorm(brand)||!fitmentField(a["Manufacturer Part Number"])||fitmentNorm(row.manufacturer_part_number)!==fitmentNorm(a["Manufacturer Part Number"])||!compatibleList(row.compatible_models).some(m=>fitmentKey(row.brand_name,row.equipment_family,m,row.model_variant??"")===e.modelKey)||a["Item Type"]!=="part"||!fitmentField(brand)||!fitmentField(a["Manufacturer Part Number"])||!compatibleList(a["Compatible Models"]).some(m=>fitmentKey(brand,family,m,variant)===e.modelKey))return invalid();
    }
    let count:number|undefined;
    if(!machine){
      const known=reference?.parts.filter(p=>fitmentNorm(p.partNumber)===fitmentNorm(a["Manufacturer Part Number"] as string))??[];
      if(known.length&&(typeof a.Assembly!=="string"||!known.some(p=>fitmentNorm(p.assembly)===fitmentNorm(a.Assembly as string))))return invalid();
      const key=fitmentNorm(brand as string)+"::"+fitmentNorm(a["Manufacturer Part Number"] as string);
      count=claims.get(key);if(!count)return invalid();used.set(key,(used.get(key)||0)+1);
    }
    seen.add(row.id);
    const {branchStockId:_a,branchStockQty:_b,branchMinStock:_c,...meta}=mapped.metadata||{};
    items.push({...mapped,metadata:{...meta,equipmentKind:row.equipment_kind as string,indexedCataloguePrice:true,indexedCatalogueRevision:e.snapshotRevision,...(count?{equipmentOemClaimCount:count}:{})}});
  }
  if(query.fitmentProductId&&!rootFound||e.modelKey===null&&items.length!==1||[...used].some(([key,count])=>count>claims.get(key)!)||claims.size!==used.size)return invalid();
  return {success:true,data:{items,discoveryMode:"fitment-v1",fitmentModelKey:e.modelKey as string|null,...(reference?{fitmentReference:reference}:{}),snapshotRevision:e.snapshotRevision,hasNextPage:false,total:items.length}};
}

export function normalizeModelDirectoryQuery(q:ProductSearchQuery){
  if(Object.keys(q).some(k=>!["discoveryMode","pageSize","search","cursor","snapshotRevision"].includes(k)))return;
  const pageSize=q.pageSize===undefined?24:parsedWhole(q.pageSize,1,48);
  if(!pageSize||q.search!==undefined&&!label(q.search,300)||Boolean(q.cursor)!==Boolean(q.snapshotRevision)||q.cursor!==undefined&&!token(q.cursor)||q.snapshotRevision!==undefined&&!token(q.snapshotRevision))return;
  return {pageSize,...(q.search?{search:q.search}:{}),...(q.cursor?{cursor:q.cursor,snapshotRevision:q.snapshotRevision}: {})};
}
type ModelDirectoryQuery=NonNullable<ReturnType<typeof normalizeModelDirectoryQuery>>;
export function parseModelDirectory(payload:unknown,context:PosAdapterContext,query:ModelDirectoryQuery):PlatformApiResult<PlatformPage<CommerceProduct>>{
  const e=record(payload);
  if(!validContext(context)||!e||e.schemaVersion!==1||!sameScope(e.scope,serviceScope(context,query))||!token(e.snapshotRevision)||query.snapshotRevision&&query.snapshotRevision!==e.snapshotRevision||!Array.isArray(e.models)||e.models.length>query.pageSize||typeof e.hasNextPage!=="boolean"||e.hasNextPage&&(!token(e.nextCursor)||e.nextCursor===query.cursor||!e.models.length)||!e.hasNextPage&&e.nextCursor!==undefined)return invalid();
  const models:ModelReferenceSummary[]=[],keys=new Set<string>();
  for(const value of e.models){const m=validateModelSummary(value);if(!m||keys.has(m.modelKey))return invalid();keys.add(m.modelKey);models.push(m);}
  return {success:true,data:{items:[],discoveryMode:"model-reference-v1",fitmentModels:models,snapshotRevision:e.snapshotRevision,hasNextPage:e.hasNextPage,nextCursor:e.nextCursor as string|undefined,pageSize:query.pageSize}};
}
