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
const contracts=await moduleUrl("src/integrations/indexedProviderContracts.ts");
const {createTotalToolsPosReadAdapter}=await import(await moduleUrl("src/integrations/totalToolsPosReadAdapter.ts",[["./equipmentIntelligence.js",await moduleUrl("src/integrations/equipmentIntelligence.ts")],["./indexedProviderContracts.js",contracts]]));
const {buildPartsFitmentIndex}=await import(await moduleUrl("src/lib/partsFitment.ts"));
const {toCatalogueProduct}=await import(await moduleUrl("src/lib/catalogueProductProjection.ts"));
const context={businessAccountId:"fixture",providerId:"fixture-pos"};
const index=createCatalogueIndex(context);
const base={active:1,online_available:1,brand_name:"Fixture",equipment_family:"Generators",price:100};
const machine={...base,id:"machine",sku:"GEN1",name:"Generator M1",equipment_kind:"machine",model_number:"M1",model_variant:"A",rentable:1,repairable:1};
const part=(id,partNumber,model="M1",variant="A",extra={})=>({...base,id,sku:id,name:"Part "+id,equipment_kind:"part",manufacturer_part_number:partNumber,compatible_models:model,model_variant:variant,assembly:"Engine",...extra});
function* rows(){
  for(let i=0;i<250000;i++)yield {id:"ordinary-"+i,sku:"SKU"+i,name:"Ordinary material "+i,active:1,online_available:1,model_number:"M1"};
  yield machine;
  yield {...machine,id:"machine-b",sku:"GEN2",model_variant:"B"};
  yield part("unique","OEM1");
  yield part("ambiguous","OEM2");
  yield part("unrelated-claim","OEM2","M9");
  yield part("version-b","OEM3","M1","B");
  yield part("hidden","OEM1","M1","A",{online_available:0});
  yield part("branch","OEM1","M1","A",{branch_id:"A"});
  yield part("unmapped","OEM4","M9","A",{equipment_kind:undefined});
  yield part("another-unmapped","OEM3","M9","B",{equipment_kind:undefined});
}
assert.equal(index.publish(rows(),"r1"),250009);
const key="fixture::generators::m1::a";
let calls=0,legacyCalls=0,tamper;
const fetchImpl=async input=>{
  const url=new URL(input);const scope=Object.fromEntries(url.searchParams);
  if(scope.pageSize)scope.pageSize=Number(scope.pageSize);
  let body;try{
    if(url.pathname.endsWith("/equipment-fitment")){calls++;body=index.fitment(scope);}
    else if(url.pathname.endsWith("/catalogue")){calls++;body=index.search(scope);}
    else{legacyCalls++;body=[];}
  }catch{return {ok:false,status:400,json:async()=>({error:"rejected"})};}
  return {ok:true,json:async()=>tamper?tamper(body):body};
};
const adapter=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",indexedCatalogueV1:true,equipmentFitmentV1:true,fetchImpl});
const discovery=await adapter.searchProducts(context,{discoveryMode:"indexed-v1",equipmentKind:"machine",pageSize:24,sort:"name"});
assert.equal(discovery.success,true);assert.deepEqual(discovery.data.items.map(p=>p.id).sort(),["machine","machine-b"]);
const parts=await adapter.searchProducts(context,{discoveryMode:"indexed-v1",equipmentKind:"part",search:"OEM1",pageSize:24,sort:"best"});
assert.equal(parts.success,true);assert.deepEqual(parts.data.items.map(p=>p.id),["unique"]);
const start=performance.now();
const q={discoveryMode:"fitment-v1",fitmentProductId:"machine"};
const graph=await adapter.searchProducts(context,q);
assert.equal(graph.success,true);assert.equal(graph.data.fitmentModelKey,key);assert.equal(graph.data.items.length,3);
const ui=graph.data.items.map(p=>toCatalogueProduct(p,new Map(),undefined));
const fitment=buildPartsFitmentIndex(ui,[],key).models[0];
assert.equal(fitment.machineProducts[0].id,"machine");
assert.equal(fitment.parts.find(p=>p.partNumber==="OEM1").product.id,"unique");
assert.equal(fitment.parts.find(p=>p.partNumber==="OEM2").product,undefined);
assert.equal(graph.data.items.find(p=>p.id==="ambiguous").metadata.equipmentOemClaimCount,2);
const variant=await adapter.searchProducts(context,{discoveryMode:"fitment-v1",fitmentModelKey:"fixture::generators::m1::b"});
assert.equal(variant.success,true);assert.equal(variant.data.items.find(p=>p.id==="version-b").metadata.equipmentOemClaimCount,2);
assert.equal((await adapter.searchProducts(context,{...q,fitmentProductId:"ordinary-1"})).success,false);
assert.equal((await adapter.searchProducts(context,{...q,fitmentModelKey:key})).success,false);
assert.equal((await adapter.searchProducts(context,{...q,fitmentProductId:"unique"})).success,false);
for(const modify of [
  e=>({...e,complete:false}),e=>({...e,scope:{...e.scope,providerId:"other"}}),e=>({...e,modelKey:"fixture::generators::m1::b"}),
  e=>({...e,items:[...e.items,e.items[0]]}),e=>({...e,items:e.items.map(p=>p.id==="unique"?{...p,compatible_models:"M7"}:p)}),
  e=>({...e,oemClaims:[]}),e=>({...e,oemClaims:[...e.oemClaims,e.oemClaims[0]]}),e=>({...e,items:e.items.map(p=>p.id==="unique"?{...p,branch_id:"A"}:p)}),
  e=>({...e,items:e.items.filter(p=>p.id!=="machine")}),
]){tamper=modify;assert.equal((await adapter.searchProducts(context,q)).success,false);}
tamper=undefined;
const disabled=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",indexedCatalogueV1:true,fetchImpl});
assert.equal((await disabled.searchProducts(context,q)).success,false);
assert.equal((await disabled.searchProducts(context,{discoveryMode:"indexed-v1",equipmentKind:"part"})).success,false);
assert.equal(legacyCalls,0);
console.log("Exact model discovery/fitment: 250,000 unrelated rows; 3-row closure; out-of-scope OEM collision suppressed; "+calls+" provider calls; "+Math.round(performance.now()-start)+" ms incl. rejection cases.");
// No guessing from model-number-only parts, no silent partial graph.
const large=[machine,{...machine,id:"unmapped-machine",sku:"U",model_number:undefined},...Array.from({length:512},(_,i)=>part("large-"+i,"P"+i))];
assert.equal(index.publish(large,"r2"),514);
assert.equal((await adapter.searchProducts(context,q)).success,false);
const unmapped=await adapter.searchProducts(context,{...q,fitmentProductId:"unmapped-machine"});
assert.equal(unmapped.success,true);assert.equal(unmapped.data.fitmentModelKey,null);assert.equal(unmapped.data.items.length,1);
assert.equal(legacyCalls,0);
index.close();
