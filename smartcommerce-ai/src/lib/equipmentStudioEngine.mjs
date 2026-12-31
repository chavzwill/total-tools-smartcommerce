// Browser-compatible worker engine. The only source of catalogue evidence is
// the explicitly imported public export. No fetch, storage, or publish action.
import {equipmentIdentityInput,identityFields,reconcileEquipmentPublication} from "./equipmentOnboardingCore.mjs";
import {publishedOnline,validatePublicEquipmentExport} from "./equipmentPublicProjection.mjs";
const norm=v=>String(v??"").trim().toLowerCase().replace(/\s+/g," ");
const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,"0")).join("");
export async function browserFingerprint(row){
  if(!globalThis.crypto?.subtle)throw Error("SECURE_CONTEXT_REQUIRED");
  return hex(await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(equipmentIdentityInput(row))));
}
function summary(r){return {productId:r.id,sku:r.sku,name:r.name,brand:r.brand_name||"",family:r.equipment_family||"",model:r.model_number||"",variant:r.model_variant||"",oem:r.manufacturer_part_number||"",kind:r.equipment_kind||"",service:[true,1].includes(r.is_service)};}
export function createEquipmentStudioEngine({fingerprint=browserFingerprint}={}){
  let catalogue,online=[],byId=new Map(),duplicateIds=new Set();
  const requireCatalogue=()=>{if(!catalogue)throw Error("IMPORT_CATALOGUE_FIRST");return catalogue;};
  function load(input,scope){
    const accepted=validatePublicEquipmentExport(input,scope);
    const next=[],nextById=new Map(),duplicates=new Set();
    for(const row of accepted.rows){
      if(!publishedOnline(row))continue;
      if(nextById.has(row.id))duplicates.add(row.id);
      nextById.set(row.id,row);next.push({row,haystack:norm([row.id,row.sku,row.name,row.brand_name,row.equipment_family,row.model_number,row.model_variant,row.manufacturer_part_number].join(" "))});
    }
    catalogue=accepted;online=next;byId=nextById;duplicateIds=duplicates;
    return {businessAccountId:accepted.businessAccountId,providerId:accepted.providerId,revision:accepted.revision,publishedOnline:online.length,projectionRows:accepted.rows.length,duplicateIdCount:duplicates.size};
  }
  function search(query){
    requireCatalogue();
    if(typeof query!=="string"||query.length>300)throw Error("INVALID_SEARCH");
    const q=norm(query),terms=q.split(" ").filter(Boolean);
    if(!terms.length)return [];
    const exact=[],prefix=[],matches=[];
    for(const entry of online){
      const {row,haystack}=entry;
      if(duplicateIds.has(row.id))continue;
      if([row.id,row.sku,row.manufacturer_part_number].some(v=>norm(v)===q)){if(exact.length<30)exact.push(row);}
      else if([row.sku,row.model_number,row.manufacturer_part_number].some(v=>norm(v).startsWith(q))){if(prefix.length<30)prefix.push(row);}
      else if(terms.every(t=>haystack.includes(t))&&matches.length<30)matches.push(row);
      if(exact.length===30)break;
    }
    return [...exact,...prefix,...matches].slice(0,30).map(summary);
  }
  async function inspect(id){
    requireCatalogue();
    if(typeof id!=="string"||!id||duplicateIds.has(id)||!byId.has(id))throw Error("EXACT_PUBLISHED_PRODUCT_NOT_FOUND");
    const r=byId.get(id);
    return {...summary(r),expectedIdentity:await fingerprint(r),identity:Object.fromEntries(identityFields.filter(k=>r[k]!==undefined).map(k=>[k,r[k]]))};
  }
  async function audit(review){
    const source=requireCatalogue();
    // First pass identifies just the exact reviewed and bounded candidate rows
    // requiring hashes. Its provisional result is never returned to the UI.
    const touched=new Map(),expected=new Map();
    if(Array.isArray(review?.links))for(const link of review.links)if(link&&typeof link.productId==="string")expected.set(link.productId,link.expectedIdentity);
    reconcileEquipmentPublication(source,review,{candidateLimit:200,fingerprint:row=>{
      touched.set(row.id,row);
      return expected.get(row.id)||"provisional";
    }});
    const verified=new Map(),rows=[...touched.values()];
    // Bounded concurrency on large reviewed catalogues, rather than 500,000
    // simultaneous WebCrypto tasks or hashing every ordinary product.
    for(let i=0;i<rows.length;i+=128)await Promise.all(rows.slice(i,i+128).map(async row=>verified.set(row.id,await fingerprint(row))));
    const result=reconcileEquipmentPublication(source,review,{candidateLimit:200,fingerprint:row=>{
      const digest=verified.get(row.id);
      if(!digest)throw Error("IDENTITY_HASH_MISSING");
      return digest;
    }});
    return {ok:result.ok,report:result.report};
  }
  return {load,search,inspect,audit};
}
