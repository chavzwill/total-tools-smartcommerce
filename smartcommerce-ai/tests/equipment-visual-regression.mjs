import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
const source=await readFile(new URL("../src/lib/equipmentVisual.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {resolveEquipmentVisual}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
const base={family:"Chainsaws",modelKey:"exact",photo:"product",preview:false,assemblyCount:2,mode:"buy"};
const approved=[{modelKey:"exact",assembledImage:"approved-complete",image:"approved-exploded",sourceTitle:"Verified",sourceUrl:"https://example.invalid/diagram",hotspots:[]}];
const preview=[{family:"Chainsaws",assembled:"representative",exploded:"illustrative"}];
const run=(overrides={},diagrams=approved)=>resolveEquipmentVisual({...base,...overrides},diagrams,preview);
for(const mode of ["buy","rent"]){const result=run({mode});assert.equal(result.view,"assembled");assert.equal(result.assembled,"approved-complete");}
for(const mode of ["parts","repair"]){const result=run({mode});assert.equal(result.view,"exploded");assert.equal(result.exploded,"approved-exploded");assert.equal(result.illustrative,false);}
assert.equal(run({mode:"parts",modelKey:"wrong"},approved).view,"assemblies");
assert.equal(run({mode:"repair",assemblyCount:0,modelKey:"wrong"},approved).view,"unavailable");
assert.equal(run({mode:"parts"},[...approved,...approved]).verified,undefined);
assert.equal(run({mode:"parts"},[]).exploded,undefined);
assert.equal(run({mode:"parts",preview:true},[]).exploded,"illustrative");
assert.equal(run({mode:"parts",preview:true},[]).illustrative,true);
assert.equal(run({mode:"buy",preview:true,representativePhoto:true},[]).assembled,"representative");
assert.equal(run({mode:"buy",preview:true},[]).assembled,"product");
assert.equal(run({mode:"parts",family:"New model",modelKey:"future",assemblyCount:1},[]).view,"assemblies");
const serviceOnly={...base,family:"Water Pumps",modelKey:undefined,productId:"pump",assemblyCount:0,mode:"repair"};
const pumpDiagram={productId:"pump",image:"pump-diagram",sourceTitle:"Approved",sourceUrl:"https://example.invalid",hotspots:[]};
assert.equal(resolveEquipmentVisual(serviceOnly,[pumpDiagram],[]).view,"exploded");
assert.equal(resolveEquipmentVisual({...serviceOnly,productId:"wrong"},[pumpDiagram],[]).view,"unavailable");
assert.equal(resolveEquipmentVisual({...serviceOnly,modelKey:"wrong"},[{...pumpDiagram,modelKey:"different"}],[]).view,"unavailable");
console.log("Equipment visual lifecycle: purchase/rent intact, parts/repair exploded, exact identities, preview isolation, ambiguity rejection, safe fallback, future service-only products.");
