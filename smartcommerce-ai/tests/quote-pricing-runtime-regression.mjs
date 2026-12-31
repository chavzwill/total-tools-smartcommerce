import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function moduleUrl(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  let javascript = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  if(path.endsWith("indexedProviderContracts.ts"))javascript=javascript.replace(JSON.stringify("../lib/modelReference.mjs"),JSON.stringify(new URL("../src/lib/modelReference.mjs",import.meta.url).href));
  if(path.endsWith("totalToolsPosReadAdapter.ts"))javascript=javascript.replace('"./equipmentIntelligence.js"',JSON.stringify(await moduleUrl("../src/integrations/equipmentIntelligence.ts"))).replace('"./indexedProviderContracts.js"',JSON.stringify(await moduleUrl("../src/integrations/indexedProviderContracts.ts")));
  return `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`;
}
const loadModule=async path=>import(await moduleUrl(path));

const { retailPrice, quoteLine, quoteTotal } = await loadModule("../src/server/commerce/quotePricing.ts");
const { createTotalToolsPosReadAdapter } = await loadModule("../src/integrations/totalToolsPosReadAdapter.ts");
const context = {providerId:"total-tools-pos",businessAccountId:"test",requestId:"quote-test"};
const row = {id:1,name:"Fixture",active:1,online_available:1,price:100,tax_rate:15};
async function productFromPos(patch={}) {
  const adapter = createTotalToolsPosReadAdapter({baseUrl:"https://pos.example.invalid",fetchImpl:async () => ({
    ok:true,json:async()=>({...row,...patch}),
  })});
  const result = await adapter.getProductById(context,"1");
  assert.equal(result.success,true);
  return result.data;
}
const product = await productFromPos();
assert.equal(product.pricing[0].taxRate,0.15);
assert.equal(product.pricing[0].taxInclusive,false);
assert.deepEqual(quoteLine(retailPrice(product,true),2),{subtotalMinor:20000,taxMinor:3000});
assert.equal(quoteTotal(20000,3000),23000);
assert.deepEqual(quoteLine(retailPrice(await productFromPos({tax_rate:0}),true),2),{subtotalMinor:20000,taxMinor:0});
for (const tax_rate of [null,undefined," ",false,-1,100.1,"not money"]) {
  assert.equal(retailPrice(await productFromPos({tax_rate}),true),undefined);
}
for (const price of [null,0,-1,false," "]) {
  assert.equal(retailPrice(await productFromPos({price}),true),undefined);
}
assert.equal(retailPrice(await productFromPos({online_available:0}),true),undefined);
assert.equal(retailPrice(await productFromPos({is_service:1}),true),undefined);
assert.equal(retailPrice({...product,metadata:{source:"preview_catalogue"}},true),undefined);
assert.equal(retailPrice({...product,pricing:[{...product.pricing[0],metadata:{liveVerified:false}}]},true),undefined);
assert.equal(retailPrice({...product,pricing:[{listPrice:100,currency:"JMD"}]},true),undefined);
assert.equal(retailPrice({...product,pricing:[{listPrice:100,currency:"",taxInclusive:true}]},true),undefined);
assert.equal(retailPrice({...product,pricing:[{listPrice:100,currency:"JPY",taxInclusive:true}]},true),undefined);
assert.deepEqual(quoteLine(retailPrice({...product,pricing:[{listPrice:100,currency:"JMD",taxInclusive:true}]},true),2),{subtotalMinor:20000,taxMinor:0});
assert.deepEqual(quoteLine(retailPrice(await productFromPos({price:10.125,tax_rate:12.5}),true),3),{subtotalMinor:3038,taxMinor:380});
assert.throws(()=>quoteLine(retailPrice(product,true),1000),/ITEM_REVALIDATION_FAILED/);
assert.throws(()=>quoteLine({amount:1e20,currency:"JMD",taxInclusive:true},1),/ITEM_REVALIDATION_FAILED/);
assert.throws(()=>quoteTotal(Number.MAX_SAFE_INTEGER,1),/ITEM_REVALIDATION_FAILED/);

// Confirm the real API call paths use the same strict pricing policy and integer totals.
for (const path of ["../api/commerce.ts","../api/guest-checkout.ts"]) {
  const source=await readFile(new URL(path,import.meta.url),"utf8");
  assert.match(source,/retailPrice\(product, true\)/);
  assert.match(source,/quoteLine\(price, (row|item)\.quantity\)/);
  assert.match(source,/quoteTotal\(subtotalMinor, taxMinor\)/);
  assert.match(source,/String\(product\.id\) === productId/);
}
console.log("Quote pricing runtime gate passed: exact POS tax, explicit zero, line rounding, preview rejection, missing/invalid prices and tax, currency and overflow guards.");
