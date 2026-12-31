import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {performance} from "node:perf_hooks";
import ts from "typescript";
import {createCatalogueIndex} from "../provider-reference/catalogue-index.mjs";
async function moduleUrl(path,replacements=[]){
  let js=ts.transpileModule(await readFile(new URL("../"+path,import.meta.url),"utf8"),{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  js=js.replace(JSON.stringify("../lib/modelReference.mjs"),JSON.stringify(new URL("../src/lib/modelReference.mjs",import.meta.url).href));
  for(const [from,to] of replacements)js=js.replace(JSON.stringify(from),JSON.stringify(to));
  return "data:text/javascript;base64,"+Buffer.from(js).toString("base64");
}
const module=await moduleUrl("src/integrations/indexedProviderContracts.ts");
const contracts=await import(module);
const {createTotalToolsPosReadAdapter}=await import(await moduleUrl("src/integrations/totalToolsPosReadAdapter.ts",[["./equipmentIntelligence.js",await moduleUrl("src/integrations/equipmentIntelligence.ts")],["./indexedProviderContracts.js",module]]));
const context={businessAccountId:"fixture-retailer",providerId:"fixture-provider"};
const index=createCatalogueIndex(context);
function* products(){
  for(let n=0;n<250000;n++){const suffix=String(n).padStart(6,"0");yield {id:"p-"+suffix,sku:"SKU-"+suffix,name:"Tool "+suffix,active:1,online_available:1,category_id:n%2?"equipment":"materials",brand_name:n%2?"Fixture A":"Fixture B",price:10,model_number:"model-"+suffix,cost:9999,internalNotes:"PRIVATE"};}
  yield {id:"hidden",sku:"HIDDEN",name:"Hidden product",active:1,online_available:0};
  yield {id:"p-249999",sku:"SKU-249999",name:"Tool 249999",active:1,online_available:1,branch_id:"A",category_id:"equipment",brand_name:"Fixture A",price:11,branch_stock_qty:4,is_rental:1};
}
const start=performance.now();
assert.equal(index.publish(products(),"rev1"),250001);
const raw=index.search({...context,pageSize:1,sort:"name"}).items[0];assert.equal(raw.cost,undefined);assert.equal(raw.internalNotes,undefined);
let calls=0,legacyCalls=0,tamper;
const asset={id:"A1",productId:"p-249999",branchId:"A",name:"Fixture rental",published:true,status:"available",ratePlans:[{currency:"JMD",dailyRate:1200}],serialNumber:"private",customerAccountId:"private"};
const fetchImpl=async input=>{
  const url=new URL(input);
  const scope=Object.fromEntries(url.searchParams);
  for(const key of ["pageSize","page","quantity"])if(scope[key]!==undefined)scope[key]=Number(scope[key]);
  if(scope.rentable!==undefined)scope.rentable=scope.rentable==="true";
  const e={schemaVersion:1,scope};
  let body;
  if(url.pathname==="/api/smartcommerce/v1/catalogue"){calls++;try{body=index.search(scope);}catch{return {ok:false,status:409,json:async()=>({error:"stale revision",internal:"PRIVATE"})};}}
  else if(url.pathname==="/api/smartcommerce/v1/rental-assets")body={...e,items:[asset],hasNextPage:false,total:1};
  else if(url.pathname==="/api/smartcommerce/v1/rental-assets/A1")body={...e,asset};
  else if(url.pathname==="/api/smartcommerce/v1/rental-availability")body={...e,checkedAt:new Date().toISOString(),availability:{productId:scope.productId,branchId:scope.branchId,rentalAssetId:scope.rentalAssetId,quantityAvailable:1,status:"in_stock"}};
  else if(url.pathname==="/api/smartcommerce/v1/repair-catalogue")body={...e,items:[{id:"repair",toolType:"Fixture tool",published:true,commonIssues:["Fault"],startingPrice:500,currency:"JMD",turnaround:"Contact for assessment"}],hasNextPage:false};
  else{legacyCalls++;body=[];}
  return {ok:true,json:async()=>tamper?tamper(body):body};
};
const adapter=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",indexedCatalogueV1:true,serviceReadsV1:true,fetchImpl});
const q={discoveryMode:"indexed-v1",pageSize:24,sort:"name"};
const queryStart=performance.now();
const r=await adapter.searchProducts(context,q);
assert.equal(r.success,true);assert.equal(r.data.items.length,24);assert.ok(r.data.nextCursor);assert.equal(calls,1);
assert.equal(r.data.items[0].id,"p-000000");
assert.equal(r.data.items[0].metadata.cost,undefined);
const second=await adapter.searchProducts(context,{...q,cursor:r.data.nextCursor,snapshotRevision:r.data.snapshotRevision});
assert.equal(second.success,true);assert.equal(second.data.items[0].id,"p-000024");assert.equal(calls,2);
assert.ok(second.data.items.every(p=>!r.data.items.some(x=>x.id===p.id)));
const exact=await adapter.searchProducts(context,{...q,sku:"SKU-249999"});
assert.equal(exact.success,true);assert.equal(exact.data.items.length,1);assert.equal(exact.data.items[0].id,"p-249999");
const fts=await adapter.searchProducts(context,{...q,search:"model-249999"});
assert.equal(fts.success,true);assert.ok(fts.data.items.some(p=>p.id==="p-249999"));
const aiSearch=await adapter.searchProducts(context,{search:"model-249999",pageSize:12});assert.equal(aiSearch.success,true);assert.equal(aiSearch.data.items[0].id,"p-249999");assert.equal(aiSearch.data.discoveryMode,"indexed-v1");
const branch=await adapter.searchProducts(context,{...q,branchId:"A",rentable:true});
assert.equal(branch.success,true);assert.equal(branch.data.items.length,1);assert.equal(branch.data.items[0].pricing[0].listPrice,11);assert.equal(branch.data.items[0].metadata.branchStockQty,undefined);assert.equal(branch.data.items[0].metadata.indexedCataloguePrice,true);
assert.equal((await adapter.searchProducts(context,{...q,sku:"HIDDEN"})).data.items.length,0);
assert.equal((await adapter.searchProducts(context,{...q,pageSize:49})).success,false);
assert.equal((await adapter.searchProducts(context,{...q,cursor:r.data.nextCursor,snapshotRevision:r.data.snapshotRevision,search:"different"})).success,false);
assert.equal((await adapter.searchProducts(context,{...q,cursor:r.data.nextCursor+"a",snapshotRevision:r.data.snapshotRevision})).success,false);
const unconfigured=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",fetchImpl});
assert.equal((await unconfigured.searchProducts(context,q)).error.code,"INDEXED_CATALOGUE_NOT_CONFIGURED");
assert.equal(legacyCalls,0);
for(const change of [e=>({...e,scope:{...e.scope,businessAccountId:"other"}}),e=>({...e,items:[{...e.items[0],online_available:0}]}),e=>({...e,items:[e.items[0],e.items[0]]}),e=>({...e,nextCursor:undefined}),e=>({...e,items:Array(25).fill(e.items[0])})]){tamper=change;assert.equal((await adapter.searchProducts(context,q)).success,false);}
tamper=undefined;
const fleet=await adapter.listRentalAssets(context,{productId:asset.productId,branchId:"A",page:1,pageSize:24});
assert.equal(fleet.success,true);assert.equal(fleet.data.items.length,1);assert.equal(fleet.data.items[0].serialNumber,undefined);assert.equal(fleet.data.items[0].customerAccountId,undefined);
assert.equal((await adapter.getRentalAssetById(context,"A1")).data.id,"A1");
const window={productId:asset.productId,branchId:"A",rentalAssetId:"A1",startDate:"2027-01-05",endDate:"2027-01-06",quantity:1};
const avail=await adapter.getRentalAvailability(context,window);
assert.equal(avail.success,true);assert.equal(avail.data[0].metadata.reservationConfirmed,false);
for(const change of [e=>({...e,checkedAt:"2020-01-01T00:00:00Z"}),e=>({...e,scope:{...e.scope,endDate:"2027-01-07"}}),e=>({...e,availability:{...e.availability,branchId:"B"}}),e=>({...e,availability:{...e.availability,quantityAvailable:2}}),e=>({...e,availability:{...e.availability,status:"out_of_stock"}})]){tamper=change;assert.equal((await adapter.getRentalAvailability(context,window)).success,false);}
tamper=undefined;
assert.equal((await adapter.getRentalAvailability(context,{...window,startDate:"2027-02-30"})).success,false);
assert.equal((await adapter.getRentalAvailability(context,{...window,endDate:window.startDate})).success,false);
assert.equal((await adapter.getRentalAvailability(context,{...window,branchId:undefined})).success,false);
assert.equal((await adapter.listRepairCatalog(context)).data.items[0].id,"repair");
assert.equal((await adapter.createRentalReservation(context,{})).success,false);
assert.equal((await adapter.createRepairRequest(context,{})).success,false);
assert.equal((await adapter.getRepairJobById(context,"private")).success,false);
assert.throws(()=>index.publish([{id:"broken",sku:"",name:"Broken",active:1,online_available:1}],"bad-rev"));
assert.equal((await adapter.searchProducts(context,{...q,sku:"SKU-249999"})).success,true);
assert.equal(index.publish([{id:"new",sku:"NEW",name:"New",active:true,online_available:true}],"rev2"),1);
assert.equal((await adapter.searchProducts(context,{...q,cursor:r.data.nextCursor,snapshotRevision:r.data.snapshotRevision})).success,false);
assert.throws(()=>index.publish([],"rev1"),/REVISION_REUSE/);
index.close();
console.log("Indexed provider: 250,000 published products + an exact branch row; single bounded page requests, SKU/FTS, branch, revision, cursor integrity, publication rollback, private-field exclusion, rental date/asset scope, repair catalogue, and write denial passed.");
console.log("Full isolated index test duration: "+Math.round(performance.now()-start)+" ms; discovery and checks after seed: "+Math.round(performance.now()-queryStart)+" ms (local synthetic data, not live provider latency).");
