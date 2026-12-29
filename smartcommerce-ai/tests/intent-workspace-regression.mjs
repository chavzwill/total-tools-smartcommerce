import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function moduleUrl(path, replacements=[]) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  let code = ts.transpileModule(source,{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  for(const [from,to] of replacements) code=code.replace(from,to);
  return `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
}
const branch = await moduleUrl("../src/lib/shoppingBranch.ts");
const {commerceIntentHref,stageCommercePhoto,takeCommercePhoto,normalizeProjectBrief,emptyProjectBrief,composeProjectPrompt} = await import(await moduleUrl("../src/lib/commerceIntent.ts",[['"./shoppingBranch"',JSON.stringify(branch)]]));
const {createLatestTask}=await import(await moduleUrl("../src/lib/latestTask.ts"));
for(const text of ["repair kit", "rental pressure washer", "photo sensor", "replacement part", "rent vs buy a generator", "1/2\" fitting & valve", "I need water for my home"]) {
  const search=new URL(commerceIntentHref("catalogue",text,"Drax Hall"),"https://example.invalid");
  assert.equal(search.pathname,"/search");
  assert.equal(search.searchParams.get("q"),text);
  assert.equal(search.searchParams.get("branch"),"Drax Hall");
  const guided=new URL(commerceIntentHref("guided",text,"Drax Hall"),"https://example.invalid");
  assert.equal(guided.pathname,"/assistant");
  assert.equal(guided.searchParams.get("prompt"),text);
}
assert.equal(commerceIntentHref("catalogue","  ","Online"),"/products");
assert.equal(commerceIntentHref("guided","  ","Kingston"),"/assistant");
assert.equal(new URL(commerceIntentHref("catalogue","test","Online"),"https://example.invalid").searchParams.has("branch"),false);
const file=new File(["test"],"photo.jpg",{type:"image/jpeg"});
stageCommercePhoto(file);
assert.equal(takeCommercePhoto(),file);
assert.equal(takeCommercePhoto(),undefined);
const latest=createLatestTask();
const a=latest.begin(),b=latest.begin();
assert.equal(a(),false); assert.equal(b(),true);
latest.invalidate(); assert.equal(b(),false);
const c=latest.begin(); assert.equal(c(),true);
console.log("Intent routing, single-use photo handoff, and stale-response generation tests passed.");

assert.equal(composeProjectPrompt({...emptyProjectBrief,task:"Repair my pump"}),"Repair my pump");
const brief = normalizeProjectBrief({task:"Install outdoor lighting",goal:"Buy",timing:"This week",budget:"25000",dimensions:"10 m"});
assert.deepEqual(brief,{task:"Install outdoor lighting",goal:"Buy",timing:"This week",budget:"25000",dimensions:"10 m"});
const projectPrompt=composeProjectPrompt(brief);
assert.ok(projectPrompt.includes("Install outdoor lighting"));
assert.ok(projectPrompt.includes("Preferred path: Buy"));
assert.ok(projectPrompt.includes("Customer timing: This week"));
assert.ok(projectPrompt.includes("Customer budget: JMD 25000"));
assert.ok(projectPrompt.includes("Customer-provided details: 10 m"));
assert.equal(normalizeProjectBrief({task:"  "}),undefined);
assert.equal(normalizeProjectBrief({task:"x",goal:"invalid",timing:"invalid",budget:123}).goal,"Explore options");
assert.equal(normalizeProjectBrief({task:"x".repeat(2000)}).task.length,1200);
console.log("Project brief normalization and explicit preference-preservation passed.");
