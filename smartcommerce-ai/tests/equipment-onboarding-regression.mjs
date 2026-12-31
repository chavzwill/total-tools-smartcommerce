import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
import {createCatalogueIndex} from "../provider-reference/catalogue-index.mjs";
import {prepareEquipmentPublication,publishEquipmentPublication,equipmentIdentityFingerprint} from "../provider-reference/equipment-onboarding.mjs";
import {validateModelReference,exactModelKey} from "../src/lib/modelReference.mjs";
async function moduleUrl(path,replacements=[]){
  let js=ts.transpileModule(await readFile(new URL("../"+path,import.meta.url),"utf8"),{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  js=js.replace(JSON.stringify("../lib/modelReference.mjs"),JSON.stringify(new URL("../src/lib/modelReference.mjs",import.meta.url).href));
  for(const [from,to] of replacements)js=js.replace(JSON.stringify(from),JSON.stringify(to));
  return "data:text/javascript;base64,"+Buffer.from(js).toString("base64");
}
const contracts=await moduleUrl("src/integrations/indexedProviderContracts.ts");
const {createTotalToolsPosReadAdapter}=await import(await moduleUrl("src/integrations/totalToolsPosReadAdapter.ts",[["./equipmentIntelligence.js",await moduleUrl("src/integrations/equipmentIntelligence.ts")],["./indexedProviderContracts.js",contracts]]));
const {buildPartsFitmentIndex}=await import(await moduleUrl("src/lib/partsFitment.ts"));
const {toCatalogueProduct}=await import(await moduleUrl("src/lib/catalogueProductProjection.ts"));
const {resolveEquipmentVisual}=await import(await moduleUrl("src/lib/equipmentVisual.ts"));
const {buildEquipmentFamilies,resolveEquipmentIdentity}=await import(await moduleUrl("src/lib/equipmentWorkspace.ts"));
const context={businessAccountId:"retailer",providerId:"provider"};
const source={title:"Approved fixture manual",url:"https://example.invalid/manual",sourceType:"manufacturer",checkedAt:"2026-12-31"};
const reference={brand:"Brand X",equipmentType:"Pumps",model:"P-10",variant:"B",source,parts:[
  {name:"Motor assembly",partNumber:"P100",assembly:"Motor",reference:"1"},
  {name:"Motor bearing",partNumber:"P101",assembly:"Motor",parentPartNumber:"P100",reference:"2"},
  {name:"Seal",partNumber:"P102",assembly:"Seal"},
  {name:"Cover",partNumber:"P103",assembly:"Housing"},
],diagram:{image:"https://example.invalid/exploded.png",assembledImage:"https://example.invalid/assembled.png",sourceTitle:source.title,sourceUrl:source.url,hotspots:[{assembly:"Motor",x:30,y:40},{assembly:"Seal",x:70,y:50}]}};
const serviceOnly={...reference,model:"P-20",variant:"A",parts:[{name:"Valve",partNumber:"SPECIAL-VALVE",assembly:"Valve"}],diagram:{...reference.diagram,hotspots:[{assembly:"Valve",x:45,y:50}]}};
const key=exactModelKey(reference.brand,reference.equipmentType,reference.model,reference.variant);
const serviceKey=exactModelKey(serviceOnly.brand,serviceOnly.equipmentType,serviceOnly.model,serviceOnly.variant);
const base={active:1,online_available:1,brand_name:"Brand X",price:100,equipment_family:"Pumps"};
const machine={...base,id:"machine",sku:"M1",name:"Pump",model_number:"P-10",model_variant:"B",repairable:0,cost:42};
const bearing={...base,id:"bearing",sku:"B1",name:"Bearing",manufacturer_part_number:"P101",price:15};
const seal={...base,id:"seal",sku:"S1",name:"Seal",manufacturer_part_number:"P102",price:25};
const unrelated={...base,id:"duplicate-seal",sku:"S2",name:"Unrelated seal",manufacturer_part_number:"P102",price:20};
const hidden={...bearing,id:"hidden",sku:"hidden",online_available:0};
const rows=[machine,bearing,seal,unrelated,hidden,{...machine,branch_id:"A",branch_stock_qty:4},...Array.from({length:3000},(_,i)=>({id:"ordinary-"+i,sku:"O"+i,name:"Ordinary "+i,active:1,online_available:1,price:10}))];
const catalogue={...context,revision:"export-1",rows};
const link=(r,kind,extra={})=>({productId:r.id,sku:r.sku,expectedIdentity:equipmentIdentityFingerprint(r),kind,modelKeys:[key],...extra});
const review={schemaVersion:1,...context,approvalRevision:"approved-1",models:[reference,serviceOnly],links:[link(machine,"machine"),link(bearing,"part",{oemPartNumber:"P101",assembly:"Motor"}),link(seal,"part",{oemPartNumber:"P102",assembly:"Seal"})]};
assert.ok(validateModelReference(reference,key));
for(const bad of [
  {...reference,variant:null},
  {...reference,price:1},
  {...reference,source:{...source,url:"http://example.invalid/manual"}},
  {...reference,source:{...source,checkedAt:"2026-02-31"}},
  {...reference,parts:[...reference.parts,reference.parts[0]]},
  {...reference,parts:[{...reference.parts[0],parentPartNumber:"P101"},reference.parts[1]]},
  {...reference,parts:[{...reference.parts[1],parentPartNumber:"missing"}]},
  {...reference,diagram:{...reference.diagram,hotspots:[{assembly:"Unknown",x:10,y:10}]}},
])assert.equal(validateModelReference(bad),undefined);
const prepared=prepareEquipmentPublication(catalogue,review);
assert.equal(prepared.ok,true);
assert.equal(prepared.report.counts.publishedOnline,3004);
assert.equal(prepared.report.counts.machinesWithExplodedView,1);
assert.equal(prepared.report.counts.ambiguousOEMIdentities,1);
assert.equal(prepared.report.counts.technicalParts,5);
assert.equal(prepared.rows.find(r=>r.id==="machine"&&!r.branch_id).repairable,0);
assert.equal(prepared.rows.find(r=>r.id==="machine"&&r.branch_id).branch_stock_qty,4);
assert.equal(prepared.rows.find(r=>r.id==="duplicate-seal").equipment_kind,undefined);
assert.ok(prepared.report.candidates.find(c=>c.productId==="duplicate-seal"&&c.requiresReview));
assert.equal(prepareEquipmentPublication({...catalogue,rows:rows.map(r=>r.id==="bearing"?{...r,price:99}:r)},review).ok,true);
assert.equal(prepareEquipmentPublication({...catalogue,rows:rows.map(r=>r.id==="bearing"?{...r,name:"Reused SKU"}:r)},review).ok,false);
assert.equal(prepareEquipmentPublication({...catalogue,rows:rows.map(r=>r.id==="machine"&&r.branch_id?{...r,model_variant:"A"}:r)},review).ok,false);
assert.equal(prepareEquipmentPublication({...catalogue,rows:rows.filter(r=>r.id!=="bearing")},review).ok,false);
assert.throws(()=>prepareEquipmentPublication(catalogue,{...review,businessAccountId:"wrong"}));
assert.throws(()=>prepareEquipmentPublication(catalogue,{...review,links:[link(bearing,"part",{oemPartNumber:"P101",assembly:"Wrong"})]}));
const index=createCatalogueIndex(context);
const publication=publishEquipmentPublication(index,catalogue,review,"publication-1");
assert.equal(publication.publishedRevision,"publication-1");
assert.equal(index.publicationAudit("publication-1").approvalRevision,"approved-1");
assert.equal(index.publicationAudit("publication-1").sourceRevision,"export-1");
const wrongIndex=createCatalogueIndex({...context,businessAccountId:"another-retailer"});
assert.throws(()=>publishEquipmentPublication(wrongIndex,catalogue,review,"wrong"));
wrongIndex.close();
let tamper,legacy=0;
const fetchImpl=async input=>{
  const url=new URL(input),scope=Object.fromEntries(url.searchParams);
  if(scope.pageSize)scope.pageSize=Number(scope.pageSize);
  let body;
  try{if(url.pathname.endsWith("/equipment-models"))body=index.models(scope);else if(url.pathname.endsWith("/equipment-fitment"))body=index.fitment(scope);else if(url.pathname.endsWith("/catalogue"))body=index.search(scope);else{legacy++;throw Error();}}
  catch{return {ok:false,status:400,json:async()=>({error:"invalid"})};}
  return {ok:true,json:async()=>tamper?tamper(body):body};
};
const adapter=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",indexedCatalogueV1:true,equipmentFitmentV1:true,fetchImpl});
const q={discoveryMode:"fitment-v1",fitmentProductId:"machine"};
const graph=await adapter.searchProducts(context,q);
assert.equal(graph.success,true);
assert.equal(graph.data.fitmentReference.parts.length,4);
assert.equal(graph.data.items.length,3);
assert.equal(graph.data.items.find(p=>p.id==="machine").repairable,false);
assert.equal(graph.data.items.find(p=>p.id==="machine").metadata.cost,undefined);
const products=graph.data.items.map(p=>toCatalogueProduct(p,new Map(),undefined));
const model=buildPartsFitmentIndex(products,[graph.data.fitmentReference],key).models[0];
assert.equal(model.parts.length,4);
assert.equal(model.parts.find(p=>p.partNumber==="P101").product.id,"bearing");
assert.equal(model.parts.find(p=>p.partNumber==="P101").name,"Motor bearing");
assert.equal(model.parts.find(p=>p.partNumber==="P101").parentPartNumber,"P100");
assert.equal(model.parts.find(p=>p.partNumber==="P102").product,undefined);
assert.equal(model.parts.find(p=>p.partNumber==="P103").product,undefined);
const visual=mode=>resolveEquipmentVisual({family:"Pumps",modelKey:key,productId:"machine",preview:false,assemblyCount:3,mode},[{...graph.data.fitmentReference.diagram,modelKey:key}],[]);
assert.equal(visual("buy").view,"assembled");
assert.equal(visual("rent").view,"assembled");
assert.equal(visual("parts").view,"exploded");
assert.equal(visual("repair").view,"exploded");
const directory=await adapter.searchProducts(context,{discoveryMode:"model-reference-v1",pageSize:1});
assert.equal(directory.success,true);assert.equal(directory.data.items.length,0);assert.equal(directory.data.fitmentModels.length,1);assert.ok(directory.data.nextCursor);
const next=await adapter.searchProducts(context,{discoveryMode:"model-reference-v1",pageSize:1,cursor:directory.data.nextCursor,snapshotRevision:directory.data.snapshotRevision});
assert.equal(next.success,true);assert.notEqual(next.data.fitmentModels[0].modelKey,directory.data.fitmentModels[0].modelKey);
const found=await adapter.searchProducts(context,{discoveryMode:"model-reference-v1",search:"SPECIAL-VALVE",pageSize:24});
assert.equal(found.success,true);assert.equal(found.data.fitmentModels[0].modelKey,serviceKey);
const service=await adapter.searchProducts(context,{discoveryMode:"fitment-v1",fitmentModelKey:serviceKey});
assert.equal(service.success,true);assert.equal(service.data.items.length,0);
const serviceIndex=buildPartsFitmentIndex([],[service.data.fitmentReference],serviceKey);
const families=buildEquipmentFamilies([],[],serviceIndex.models);
const identity=resolveEquipmentIdentity(families,[],[],serviceIndex.models,{family:"",modelKey:serviceKey});
assert.equal(identity.conflict,false);assert.equal(identity.model.parts.length,1);assert.equal(identity.model.machineProducts.length,0);
assert.equal(identity.model.parts[0].product,undefined);
for(const modify of [
  e=>({...e,referenceModel:{...e.referenceModel,variant:"A"}}),
  e=>({...e,referenceModel:{...e.referenceModel,parts:[{...e.referenceModel.parts[0],price:5}]}}),
  e=>({...e,items:e.items.map(p=>p.id==="bearing"?{...p,assembly:"Wrong"}:p)}),
]){tamper=modify;assert.equal((await adapter.searchProducts(context,q)).success,false);}
tamper=e=>({...e,models:[{...e.models[0],price:1}]});
assert.equal((await adapter.searchProducts(context,{discoveryMode:"model-reference-v1"})).success,false);
tamper=undefined;
assert.throws(()=>index.publish(prepared.rows,"bad-reference",[{...reference,brand:""}]));
assert.equal(index.fitment({...context,fitmentProductId:"machine"}).snapshotRevision,"publication-1");
assert.throws(()=>publishEquipmentPublication(index,{...catalogue,rows:rows.filter(r=>r.id!=="bearing")},review,"blocked"));
assert.equal(index.fitment({...context,fitmentProductId:"machine"}).snapshotRevision,"publication-1");
assert.equal(index.publicationAudit("blocked"),undefined);
publishEquipmentPublication(index,catalogue,review,"publication-2");
assert.equal((await adapter.searchProducts(context,{discoveryMode:"model-reference-v1",pageSize:1,cursor:directory.data.nextCursor,snapshotRevision:directory.data.snapshotRevision})).success,false);
assert.equal(legacy,0);
index.close();
console.log("Equipment onboarding/technical directory: exact SKU review, stale/branch/tenant conflicts, approval rollback, independent model references, no invented stock, reference-only service model, exact diagrams and bounded model/OEM discovery passed.");
