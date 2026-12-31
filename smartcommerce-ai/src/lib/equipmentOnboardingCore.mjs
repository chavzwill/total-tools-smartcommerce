// Portable reconciliation. No Node, storage, network, or UI imports.
import {exactModelKey,validateModelReference} from "./modelReference.mjs";
const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const only=(v,keys)=>record(v)&&Object.keys(v).every(k=>keys.includes(k));
const label=(v,max=200)=>typeof v==="string"&&v.trim()===v&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const norm=v=>typeof v==="string"?v.trim().toLowerCase().replace(/\s+/g," "):"";
const publicRow=r=>record(r)&&[true,1].includes(r.active)&&[true,1].includes(r.online_available);
const compatibility=v=>typeof v==="string"?v.split(/[,;|\n]+/).map(norm).filter(Boolean).sort():[];
export const identityFields=["id","sku","name","brand_name","equipment_family","equipment_kind","model_number","model_variant","manufacturer_part_number","compatible_models","assembly","parent_part_number","diagram_reference","is_service"];
// A review survives price/stock changes, but not a reused SKU, identity edit, or service reclassification.
export function equipmentIdentityInput(row){return JSON.stringify(identityFields.map(k=>[k,row[k]??null]));}
const has=(r,k)=>r[k]!==undefined&&r[k]!==null&&r[k]!=="";
function mergeTechnical(row,technical){
  if([true,1].includes(row.is_service))throw Error("SERVICE_RECORD");
  for(const [k,v] of Object.entries(technical)){
    if(!has(row,k))continue;
    if(k==="compatible_models"){
      if(JSON.stringify(compatibility(row[k]))!==JSON.stringify(compatibility(v)))throw Error("CONFLICT_"+k);
    }else if(norm(row[k])!==norm(v)||typeof row[k]!=="string")throw Error("CONFLICT_"+k);
  }
  if(technical.equipment_kind==="machine"&&(has(row,"manufacturer_part_number")||has(row,"compatible_models")))throw Error("CONFLICT_PART_IDENTITY");
  // Explicit non-empty variant cannot be erased because an approved unversioned model exists.
  if(has(row,"model_variant")&&norm(row.model_variant)!==norm(technical.model_variant))throw Error("CONFLICT_VARIANT");
  return {...row,...technical};
}
function readModels(review){
  const models=new Map(),oemModels=new Map();
  for(const input of review.models){
    const model=validateModelReference(input);
    if(!model)throw Error("INVALID_MODEL_REFERENCE");
    const key=exactModelKey(model.brand,model.equipmentType,model.model,model.variant);
    if(models.has(key))throw Error("DUPLICATE_MODEL_REFERENCE");
    models.set(key,model);
    for(const p of model.parts){
      const id=norm(model.brand)+"::"+norm(p.partNumber);
      const values=oemModels.get(id)||new Set();
      values.add(key);oemModels.set(id,values);
    }
  }
  return {models,oemModels};
}
function mappingTechnical(link,models){
  if(!only(link,["productId","sku","expectedIdentity","kind","modelKeys","oemPartNumber","assembly"])||!label(link.productId)||!label(link.sku)||typeof link.expectedIdentity!=="string"||!/^[a-f0-9]{64}$/.test(link.expectedIdentity)||!["machine","part"].includes(link.kind)||!Array.isArray(link.modelKeys)||!link.modelKeys.length||link.modelKeys.length>100||new Set(link.modelKeys).size!==link.modelKeys.length)throw Error("INVALID_LINK");
  const selected=link.modelKeys.map(key=>models.get(key));
  if(selected.some(m=>!m))throw Error("UNKNOWN_MODEL_REFERENCE");
  const first=selected[0];
  if(selected.some(m=>norm(m.brand)!==norm(first.brand)||norm(m.equipmentType)!==norm(first.equipmentType)||norm(m.variant)!==norm(first.variant)))throw Error("MIXED_RELATIONSHIP_SCOPE");
  const technical={brand_name:first.brand,equipment_family:first.equipmentType,equipment_kind:link.kind,model_variant:first.variant||""};
  if(link.kind==="machine"){
    if(selected.length!==1||link.oemPartNumber!==undefined||link.assembly!==undefined)throw Error("INVALID_MACHINE_LINK");
    return {...technical,model_number:first.model};
  }
  if(!label(link.oemPartNumber)||!label(link.assembly)||selected.some(m=>!m.parts.some(p=>norm(p.partNumber)===norm(link.oemPartNumber)&&norm(p.assembly)===norm(link.assembly))))throw Error("UNVERIFIED_PART_RELATIONSHIP");
  if(selected.some(m=>/[,;|\n]/.test(m.model)))throw Error("MODEL_LIST_DELIMITER_UNSUPPORTED");
  const assembly=first.parts.find(p=>norm(p.partNumber)===norm(link.oemPartNumber)&&norm(p.assembly)===norm(link.assembly)).assembly;
  if(selected.some(m=>!m.parts.some(p=>norm(p.partNumber)===norm(link.oemPartNumber)&&p.assembly===assembly)))throw Error("ASSEMBLY_LABEL_CONFLICT");
  return {...technical,manufacturer_part_number:link.oemPartNumber,compatible_models:selected.map(m=>m.model).join("; "),assembly};
}

/** Prepare only from a public POS export. The reviewed links are explicit; candidates are informational. */
export function reconcileEquipmentPublication(catalogue,review,{candidateLimit=200,fingerprint}={}){
  if(typeof fingerprint!=="function")throw Error("IDENTITY_HASH_REQUIRED");
  if(!only(catalogue,["businessAccountId","providerId","revision","rows"])||!label(catalogue.businessAccountId)||!label(catalogue.providerId)||!label(catalogue.revision,100)||!Array.isArray(catalogue.rows))throw Error("INVALID_CATALOGUE_EXPORT");
  if(!only(review,["schemaVersion","businessAccountId","providerId","approvalRevision","models","links"])||review.schemaVersion!==1||review.businessAccountId!==catalogue.businessAccountId||review.providerId!==catalogue.providerId||!label(review.approvalRevision,100)||!Array.isArray(review.models)||!Array.isArray(review.links))throw Error("INVALID_REVIEW_SCOPE");
  if(!Number.isInteger(candidateLimit)||candidateLimit<0||candidateLimit>2000)throw Error("INVALID_CANDIDATE_LIMIT");
  const {models,oemModels}=readModels(review);
  const links=new Map(),online=new Map(),duplicates=new Set(),branchIdentities=new Set();
  for(const link of review.links){
    const technical=mappingTechnical(link,models);
    if(links.has(link.productId))throw Error("DUPLICATE_REVIEW_LINK");
    links.set(link.productId,{link,technical});
  }
  // Only published online IDs establish sellable identities. Branch rows may repeat an ID.
  for(const row of catalogue.rows){
    if(!publicRow(row))continue;
    if(!label(row.id)||!label(row.sku)||!label(row.name,500)||row.branch_id!==undefined&&!label(row.branch_id))throw Error("INVALID_PRODUCT_PROJECTION");
    const identity=(row.branch_id??"")+"\u0000"+row.id;
    if(branchIdentities.has(identity))duplicates.add(identity);
    branchIdentities.add(identity);
    if(!row.branch_id)online.set(row.id,row);
  }
  const issues=[],blocked=new Set(),candidates=[],resolved=new Set(),graphCoverage=new Set(),diagramCoverage=new Set(),counts={publishedOnline:online.size,approvedLinks:links.size,machineRows:0,partRows:0,machinesWithModelReference:0,machinesWithExplodedView:0,referenceModels:models.size,technicalParts:0,candidateRows:0};
  const addIssue=(code,id)=>{blocked.add(id);if(issues.length<2000)issues.push({code,productId:id});};
  for(const duplicate of duplicates)addIssue("DUPLICATE_PUBLIC_ROW",duplicate.split("\u0000").at(-1));
  for(const [id,{link,technical}] of links){
    const raw=online.get(id);
    if(!raw){addIssue("REVIEW_PRODUCT_NOT_PUBLISHED",id);continue;}
    if(raw.sku!==link.sku||fingerprint(raw)!==link.expectedIdentity){addIssue("STALE_SKU_IDENTITY",id);continue;}
    try{mergeTechnical(raw,technical);resolved.add(id);}catch(e){addIssue(e.message,id);}
  }
  // A conflicting branch row blocks the approval before any projection is produced.
  for(const row of catalogue.rows){
    if(!publicRow(row)||!row.branch_id||!resolved.has(row.id))continue;
    const {link,technical}=links.get(row.id);
    if(row.sku!==link.sku){addIssue("BRANCH_SKU_CONFLICT",row.id);continue;}
    try{mergeTechnical(row,technical);}catch(e){addIssue(e.message,row.id);}
  }
  for(const model of models.values())counts.technicalParts+=model.parts.length;
  const resultRows=catalogue.rows.map(row=>{
    if(!publicRow(row))return row;
    return resolved.has(row.id)&&!blocked.has(row.id)?mergeTechnical(row,links.get(row.id).technical):row;
  });
  // Independent verification of the published relationship; do not silently publish a known reference conflict.
  const oemClaims=new Map();
  for(const row of resultRows){
    if(!publicRow(row)||row.branch_id)continue;
    if(label(row.brand_name)&&label(row.manufacturer_part_number)){
      const identity=norm(row.brand_name)+"::"+norm(row.manufacturer_part_number);
      oemClaims.set(identity,(oemClaims.get(identity)||0)+1);
    }
    const key=exactModelKey(row.brand_name,row.equipment_family,row.model_number,row.model_variant??"");
    const reference=key?models.get(key):undefined;
    if(row.equipment_kind==="machine"){
      counts.machineRows++;
      if(reference){counts.machinesWithModelReference++;graphCoverage.add(key);if(reference.diagram){counts.machinesWithExplodedView++;diagramCoverage.add(key);}}
    }else if(row.equipment_kind==="part"){
      counts.partRows++;
      for(const model of compatibility(row.compatible_models)){
        const ref=models.get(exactModelKey(row.brand_name,row.equipment_family,model,row.model_variant??""));
        if(!ref)continue;
        const known=ref.parts.filter(p=>norm(p.partNumber)===norm(row.manufacturer_part_number));
        if(known.length&&!known.some(p=>norm(p.assembly)===norm(row.assembly)))addIssue("REFERENCE_ASSEMBLY_CONFLICT",row.id);
      }
    }
    if(!links.has(row.id)){
      const suggestions=new Set();
      if(reference&&!has(row,"manufacturer_part_number")&&!has(row,"compatible_models"))suggestions.add(key);
      const partKeys=oemModels.get(norm(row.brand_name)+"::"+norm(row.manufacturer_part_number));
      for(const k of partKeys||[])suggestions.add(k);
      if(suggestions.size){
        counts.candidateRows++;
        if(candidates.length<candidateLimit)candidates.push({productId:row.id,sku:row.sku,expectedIdentity:fingerprint(row),possibleModelKeys:[...suggestions].slice(0,100),requiresReview:true});
      }
    }
  }
  const collisionCount=[...oemClaims.values()].filter(n=>n>1).length;
  return {ok:blocked.size===0,rows:resultRows,references:[...models.values()],report:{catalogueRevision:catalogue.revision,approvalRevision:review.approvalRevision,counts:{...counts,distinctModelsWithInventory:graphCoverage.size,distinctModelsWithDiagram:diagramCoverage.size,ambiguousOEMIdentities:collisionCount},blockedProductCount:blocked.size,issues,candidates,candidatesTruncated:counts.candidateRows>candidates.length}};
}
