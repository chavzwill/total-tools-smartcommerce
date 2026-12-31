import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
async function moduleUrl(path,replacements=[]){
  const src=await readFile(new URL("../"+path,import.meta.url),"utf8");
  let code=ts.transpileModule(src,{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  code=code.replace(JSON.stringify("../lib/modelReference.mjs"),JSON.stringify(new URL("../src/lib/modelReference.mjs",import.meta.url).href));
  for(const [name,url] of replacements)code=code.replace(JSON.stringify(name),JSON.stringify(url));
  return "data:text/javascript;base64,"+Buffer.from(code).toString("base64");
}
const regUrl=await moduleUrl("src/integrations/equipmentIntelligence.ts");
const {parseEquipmentIntelligence,applyEquipmentIntelligence}=await import(regUrl);
const {createTotalToolsPosReadAdapter}=await import(await moduleUrl("src/integrations/totalToolsPosReadAdapter.ts",[["./equipmentIntelligence.js",regUrl],["./indexedProviderContracts.js",await moduleUrl("src/integrations/indexedProviderContracts.ts")]]));
const {toCatalogueProduct,verifiedInventory}=await import(await moduleUrl("src/lib/catalogueProductProjection.ts"));
const {collectCataloguePages}=await import(await moduleUrl("src/lib/cataloguePagination.ts"));
const {buildPartsFitmentIndex,getAssemblies}=await import(await moduleUrl("src/lib/partsFitment.ts"));
const {buildEquipmentFamilies,resolveEquipmentIdentity,equipmentRepairEligibility,exactRentalMatches}=await import(await moduleUrl("src/lib/equipmentWorkspace.ts"));
const {resolveEquipmentVisual}=await import(await moduleUrl("src/lib/equipmentVisual.ts"));
const {availabilityFromPosCatalogueSnapshot}=await import(await moduleUrl("src/lib/posBranchInventorySnapshot.ts"));
const context={businessAccountId:"fixture-retailer",providerId:"fixture-pos"};
const source={sourceTitle:"Fixture approved model entry",sourceUrl:"https://example.invalid/evidence"};
const diagram={image:"https://example.invalid/exploded.webp",assembledImage:"https://example.invalid/complete.webp",...source,hotspots:[{assembly:"Pump",x:50,y:45}]};
const manifest={schemaVersion:1,revision:"fixture-r1",...context,entries:[
  {productId:"1",sku:"PUMP-X",kind:"machine",brand:"Fixture Brand",family:"Pumps",model:"X",variant:"B",repairable:true,...source,diagram},
  {productId:"2",sku:"SEAL-2",kind:"part",brand:"Fixture Brand",family:"Pumps",oemPartNumber:"OEM-2",compatibleModels:["X"],variant:"B",assembly:"Pump",...source},
]};
const json=JSON.stringify(manifest);
const parsed=parseEquipmentIntelligence(json);assert.equal(parsed.ok,true);
assert.equal(parseEquipmentIntelligence(undefined).ok,true);
for(const value of ["{",JSON.stringify({...manifest,entries:[manifest.entries[0],manifest.entries[0]]}),JSON.stringify({...manifest,entries:[{...manifest.entries[0],price:1}]}),JSON.stringify({...manifest,entries:[{...manifest.entries[0],diagram:{...diagram,image:"javascript:alert(1)"}}]}),JSON.stringify({...manifest,entries:[{...manifest.entries[0],diagram:{...diagram,hotspots:[{assembly:"Pump",x:101,y:5}]}}]})])assert.equal(parseEquipmentIntelligence(value).ok,false);
const base={id:"1",sku:"PUMP-X",name:"Pump",businessAccountId:context.businessAccountId,active:true,purchasable:true,pricing:[{listPrice:123,currency:"JMD"}],metadata:{liveVerified:true}};
const enriched=applyEquipmentIntelligence(base,context,parsed.manifest);
assert.equal(enriched.attributes.Model,"X");
assert.equal(enriched.attributes["Model Variant"],"B");
assert.equal(enriched.repairable,true);
assert.equal(enriched.equipmentDiagram.image,diagram.image);
assert.equal(enriched.metadata.equipmentIntelligenceRevision,"fixture-r1");
assert.equal(enriched.pricing,base.pricing);
assert.equal(enriched.metadata.liveVerified,true);
assert.equal(enriched.rentable,undefined);
assert.equal(enriched.purchasable,true);
assert.equal(applyEquipmentIntelligence({...base,repairable:false},context,parsed.manifest).repairable,false);
for(const [product,ctx] of [[{...base,sku:"different"},context],[base,{...context,providerId:"other"}],[base,{...context,businessAccountId:"other"}],[{...base,businessAccountId:"other"},context],[{...base,active:false},context],[{...base,id:"999"},context]])assert.equal(applyEquipmentIntelligence(product,ctx,parsed.manifest).equipmentDiagram,undefined);
for(const patch of [{brand:"Different Brand"},{attributes:{Model:"Y"}},{attributes:{"Manufacturer Part Number":"M-123"}},{attributes:{"Item Type":"service"}}]){
 const conflict=applyEquipmentIntelligence({...base,...patch},context,parsed.manifest);
 assert.equal(conflict.metadata.equipmentIntelligenceStatus,"conflict");
 assert.equal(conflict.equipmentDiagram,undefined);
}
const rows=[
 {id:"1",sku:"PUMP-X",name:"Fixture pump",category_id:"cat-pumps",price:1200,active:1,online_available:1,brand_name:"Fixture Brand",model_number:"X",branch_id:"A",branch_stock_qty:3,branch_min_stock:2,image_path:"https://example.invalid/pump.webp"},
 {id:"2",sku:"SEAL-2",name:"Fixture seal",category_id:"cat-parts",price:150,active:1,online_available:1,brand_name:"Fixture Brand",manufacturer_part_number:"OEM-2",branch_id:"A",branch_stock_qty:0,branch_min_stock:2},
 {id:"3",sku:"CEMENT",name:"Ordinary cement",category_id:"cat-building",price:100,active:1,online_available:1,branch_id:"A",branch_stock_qty:30},
 {id:"4",sku:"UNLISTED",name:"Unpublished",price:25,active:1,online_available:0},
 {id:"5",sku:"RENT-X",name:"Rental-only",category_id:"cat-pumps",price:50,active:1,online_available:1,is_rental:1,branch_id:"A",branch_stock_qty:1},
 {id:"6",sku:"SERVICE-X",name:"Repair service",category_id:"cat-pumps",price:45,active:1,online_available:1,is_service:1},
];
const adapter=createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",equipmentIntelligenceJson:json,fetchImpl:async input=>{const url=new URL(input);const record=url.pathname.includes("/api/products/")?rows.find(r=>r.id===url.pathname.split("/").at(-1)):{products:rows};return {ok:true,json:async()=>record};}});
const result=await adapter.searchProducts(context,{branchId:"A"});
assert.equal(result.success,true);
const categories=new Map(["pumps","parts","building"].map(name=>["cat-"+name,{name:name[0].toUpperCase()+name.slice(1),id:"cat-"+name}]));
const project=p=>toCatalogueProduct(p,categories,availabilityFromPosCatalogueSnapshot(p,"A"),"A","Kingston","fallback");
const products=result.data.items.filter(p=>p.active===true).map(project);
const [machine,part,ordinary,rental,service]=products;
assert.equal(machine.category,"Pumps");assert.equal(machine.specs.Brand,"Fixture Brand");
assert.equal(machine.equipmentImage,"https://example.invalid/pump.webp");
assert.equal(machine.equipmentDiagram.image,diagram.image);
assert.match(machine.stockStatus,/3 provider-listed available/);
assert.equal(part.purchaseBlockedReason,"Out of stock at Kingston");
assert.equal(part.equipmentImage,null);
assert.equal(rental.purchasable,false);assert.equal(rental.badge,"Rental offered");assert.equal(service.purchasable,false);
assert.equal(products.some(p=>p.id==="4"),false);
const models=buildPartsFitmentIndex(products,[]).models;
assert.equal(models.length,1);assert.equal(models[0].machineProducts[0].id,"1");
assert.equal(models[0].parts[0].product.id,"2");
assert.equal(getAssemblies(models[0])[0].name,"Pump");
const asset={id:"R1",productId:"1",name:"Rental asset",category:"Pumps",specs:{},image:"",branchId:"A"};
const otherAsset={...asset,id:"R2",productId:"5"};
const families=buildEquipmentFamilies(products,[asset,otherAsset],models);
assert.ok(families.some(f=>f.name==="Pumps"));
assert.ok(!families.flatMap(f=>f.products).some(p=>p.id===ordinary.id||p.id===part.id||p.id===service.id));
const selection={family:"Pumps",productId:machine.id,modelKey:models[0].key};
const exact=resolveEquipmentIdentity(families,products,[asset,otherAsset],models,selection);
assert.equal(exact.conflict,false);assert.equal(exact.model.key,models[0].key);
assert.equal(exactRentalMatches([asset,otherAsset],machine.id)[0].id,"R1");
assert.equal(resolveEquipmentIdentity(families,products,[asset],models,{...selection,rentalId:"R2"}).conflict,true);
assert.equal(resolveEquipmentIdentity(families,products,[asset],models,{...selection,productId:"5"}).conflict,true);
assert.equal(resolveEquipmentIdentity(families,products,[asset],models,{...selection,family:"Different"}).conflict,true);
assert.equal(resolveEquipmentIdentity(families,products,[asset],models,{...selection,modelKey:"other"}).conflict,true);
assert.equal(equipmentRepairEligibility(machine,true),"offered");
assert.equal(equipmentRepairEligibility(ordinary,true),"unconfirmed");
assert.equal(equipmentRepairEligibility({...ordinary,repairable:false},true),"not_offered");
assert.equal(equipmentRepairEligibility({...ordinary,repairable:false},false),"not_offered");
const visual=resolveEquipmentVisual({family:"Pumps",modelKey:models[0].key,productId:machine.id,preview:false,mode:"parts",assemblyCount:1},[{...machine.equipmentDiagram,productId:machine.id,modelKey:models[0].key}],[]);
assert.equal(visual.view,"exploded");assert.equal(visual.illustrative,false);
assert.equal(resolveEquipmentVisual({family:"Pumps",modelKey:models[0].key,productId:"other",preview:false,mode:"parts",assemblyCount:1},[{...machine.equipmentDiagram,productId:machine.id,modelKey:models[0].key}],[]).view,"assemblies");
const duplicate={...part,id:"duplicate",sku:"SECOND"};
assert.equal(buildPartsFitmentIndex([...products,duplicate]).models[0].parts[0].product,undefined);
assert.equal(buildPartsFitmentIndex([...products,{...duplicate,equipmentIntelligenceStatus:"conflict"}]).models[0].parts[0].product,undefined);
const ownModelOnly={...part,specs:{Brand:"Fixture Brand","OEM Part Number":"X",Model:"X"}};
assert.equal(buildPartsFitmentIndex([ownModelOnly]).models.length,0);
const wrongStock=[{productId:"not-this-product",branchId:"A",status:"in_stock",quantityAvailable:99}];
const wrong=toCatalogueProduct(result.data.items[0],categories,wrongStock,"A","Kingston","fallback");
assert.match(wrong.stockStatus,/not confirmed/);
const dupStock=[1,2].map(quantityAvailable=>({productId:"1",branchId:"A",status:"in_stock",quantityAvailable}));
assert.match(toCatalogueProduct(result.data.items[0],categories,dupStock,"A","Kingston","fallback").stockStatus,/not confirmed/);
assert.equal(verifiedInventory({...dupStock[0],quantityAvailable:0}),false);
assert.equal(verifiedInventory({...dupStock[0],metadata:{source:"preview_catalogue"}}),false);
const priceData={...result.data.items[0],pricing:[{currency:"USD",listPrice:10,metadata:{branchId:"B"}}]};
assert.equal(toCatalogueProduct(priceData,categories,undefined,"A","Kingston","fallback").price,0);
assert.equal(toCatalogueProduct({...priceData,pricing:[{currency:"USD",listPrice:10},{currency:"JMD",listPrice:12}]},categories,undefined,undefined,undefined,"fallback").purchaseBlockedReason,"Price unavailable");
const success=data=>({success:true,data});
const page=(ids,hasNextPage,total,page,nextCursor)=>success({items:ids.map(id=>({id})),hasNextPage,total,page,nextCursor});
const paginated=await collectCataloguePages(async ({page:queryPage,cursor})=>queryPage===1?page(["1","2"],true,3,1,"more"):(assert.equal(cursor,"more"),page(["3"],false,3,2)));
assert.deepEqual(paginated,{ok:true,items:[{id:"1"},{id:"2"},{id:"3"}]});
for(const fetchPage of [async()=>page(["1"],false,2,1),async()=>page(["1"],true,3,1,"repeat"),async({page:n})=>n===1?page(["1"],true,2,1):page(["1"],false,2,2),async()=>page(["1"],false,10001,1),async({page:n})=>n===1?page(["1"],true,2,1):({success:false,error:{message:"offline"}})])assert.equal((await collectCataloguePages(fetchPage)).ok,false);
assert.equal((await collectCataloguePages(async()=>page(["1","2"],false,2,1),{maxItems:1})).ok,false);
console.log("Equipment intelligence integration: tenant/SKU scope, validation, POS authority, exact model and OEM joins, approved visuals, service eligibility, stock evidence, and complete pagination passed.");
