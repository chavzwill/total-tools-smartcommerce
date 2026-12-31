// Offline retailer onboarding. No network, POS writes, or source-document harvesting.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {createCatalogueIndex} from "./catalogue-index.mjs";
import {equipmentIdentityInput,identityFields,reconcileEquipmentPublication} from "../src/lib/equipmentOnboardingCore.mjs";

const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const only=(v,keys)=>record(v)&&Object.keys(v).every(k=>keys.includes(k));
const publicRow=r=>record(r)&&[true,1].includes(r.active)&&[true,1].includes(r.online_available);
export const equipmentIdentityFingerprint=row=>createHash("sha256").update(equipmentIdentityInput(row)).digest("hex");
export function prepareEquipmentPublication(catalogue,review,options={}){
  return reconcileEquipmentPublication(catalogue,review,{...options,fingerprint:equipmentIdentityFingerprint});
}

export function publishEquipmentPublication(index,catalogue,review,revision){
  const context=index.publicationContext();
  if(context.businessAccountId!==catalogue.businessAccountId||context.providerId!==catalogue.providerId)throw Error("PUBLICATION_TENANT_MISMATCH");
  const result=prepareEquipmentPublication(catalogue,review);
  if(!result.ok)throw Error("REVIEW_CONFLICT_PUBLICATION_BLOCKED");
  // Atomic model and SKU revision; a failed insert never switches the previous live snapshot.
  const publishedRows=index.publish(result.rows,revision,result.references,{...context,sourceRevision:catalogue.revision,approvalRevision:review.approvalRevision,coverage:result.report.counts});
  return {...result.report,publishedRows,publishedRevision:revision};
}

function main(){
  const [command,cataloguePath,reviewPath,output,revision]=process.argv.slice(2);
  if(command==="inspect"&&cataloguePath&&reviewPath&&!output&&!revision){
    const catalogue=JSON.parse(readFileSync(cataloguePath,"utf8"));
    if(!only(catalogue,["businessAccountId","providerId","revision","rows"])||!Array.isArray(catalogue.rows))throw Error("INVALID_CATALOGUE_EXPORT");
    const found=catalogue.rows.filter(r=>publicRow(r)&&!r.branch_id&&r.id===reviewPath);
    if(found.length!==1)throw Error("EXACT_PUBLISHED_PRODUCT_NOT_FOUND");
    console.log(JSON.stringify({productId:found[0].id,sku:found[0].sku,expectedIdentity:equipmentIdentityFingerprint(found[0]),identity:Object.fromEntries(identityFields.filter(k=>found[0][k]!==undefined).map(k=>[k,found[0][k]]))},null,2));return;
  }
  if(!["audit","publish"].includes(command)||!cataloguePath||!reviewPath||command==="publish"&&(!output||!revision)||command==="audit"&&(output||revision))throw Error("USAGE: node provider-reference/equipment-onboarding.mjs inspect <public-export.json> <product-id> | audit <public-export.json> <review.json> | publish <public-export.json> <review.json> <local-index.sqlite> <new-revision>");
  const catalogue=JSON.parse(readFileSync(cataloguePath,"utf8")),review=JSON.parse(readFileSync(reviewPath,"utf8"));
  if(command==="audit"){
    const result=prepareEquipmentPublication(catalogue,review);console.log(JSON.stringify(result.report,null,2));if(!result.ok)process.exitCode=2;return;
  }
  // Fail before creating a database when review is invalid.
  const result=prepareEquipmentPublication(catalogue,review);
  if(!result.ok){console.log(JSON.stringify(result.report,null,2));process.exitCode=2;return;}
  const index=createCatalogueIndex({businessAccountId:catalogue.businessAccountId,providerId:catalogue.providerId,filename:output});
  try{console.log(JSON.stringify({...result.report,publishedRows:index.publish(result.rows,revision,result.references,{businessAccountId:catalogue.businessAccountId,providerId:catalogue.providerId,sourceRevision:catalogue.revision,approvalRevision:review.approvalRevision,coverage:result.report.counts}),publishedRevision:revision},null,2));}finally{index.close();}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{main();}catch(e){console.error("Equipment onboarding failed:",e.message);process.exitCode=1;}
}
