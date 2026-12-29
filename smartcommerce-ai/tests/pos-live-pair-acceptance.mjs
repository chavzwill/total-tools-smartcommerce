import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && specifier.endsWith('.js') && context.parentURL) {
      const candidate = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (fs.existsSync(candidate)) return { url: candidate.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText,
      };
    }
    return next(url, context);
  },
});

const posRoot = process.env.POS_ACCEPTANCE_POS_ROOT;
const fixturePath = process.env.POS_ACCEPTANCE_FIXTURE_PATH;
const httpOrigin = process.env.POS_ACCEPTANCE_HTTP_ORIGIN || 'http://127.0.0.1:3001';
assert.ok(posRoot, 'POS_ACCEPTANCE_POS_ROOT is required');
assert.ok(fixturePath && fs.existsSync(fixturePath), 'POS acceptance fixture JSON is required');

const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const fixtureScript = fileURLToPath(new URL('./pos-live-pair-fixture.cjs', import.meta.url));
const exec = promisify(execFile);
const { deliverPosOrder } = await import('../src/server/posOrderDelivery.ts');
const { createTotalToolsPosReadAdapter } = await import('../src/integrations/totalToolsPosReadAdapter.ts');
const { retailPrice, quoteLine, quoteTotal } = await import('../src/server/commerce/quotePricing.ts');

async function fixtureCommand(command, ...args) {
  const result = await exec(process.execPath, [fixtureScript, command, ...args.map(String)], {
    cwd: posRoot,
    env: { ...process.env, POS_ACCEPTANCE_POS_ROOT: posRoot, POS_ACCEPTANCE_FIXTURE_PATH: fixturePath },
    timeout: 20_000,
  });
  return JSON.parse(result.stdout.trim());
}

function localBridgeFetch(dropFirstPostResponse = false) {
  let drop = dropFirstPostResponse;
  return async (input, init = {}) => {
    const requested = new URL(input instanceof URL ? input.toString() : String(input));
    const local = new URL(requested.pathname + requested.search, httpOrigin);
    const response = await fetch(local, init);
    if (drop && String(init.method || 'GET').toUpperCase() === 'POST') {
      drop = false;
      await response.arrayBuffer();
      throw new Error('SIMULATED_LOST_POS_RESPONSE');
    }
    return response;
  };
}

function row(name, product, quantity, expectedTotal, attempts = 1) {
  const external = `sc-accept-${name}`;
  return {
    id: `out-${name}`,
    websiteEntityId: external,
    attempts,
    leaseToken: `lease-${name}`,
    payload: {
      external_order_id: external,
      branch_id: fixture.branchId,
      items: [{ product_id: product.id, quantity }],
      payment_method: 'online',
      external_payment_reference: `pay-${name}`,
      expected_pos_total: expectedTotal,
    },
  };
}

const config = (fetchImpl) => ({
  baseUrl: 'https://pos.acceptance.test',
  apiKey: fixture.apiKey,
  fetchImpl,
});

async function inspect(product, externalId) {
  return fixtureCommand('inspect', product.id, externalId);
}

// Authenticate to the actual isolated POS using the dedicated public read key.
// The order writer is separate; never use its broader credential for customer reads.
const readKey = process.env.SMARTCOMMERCE_READ_API_KEY;
assert.ok(readKey, 'Isolated POS acceptance read credential is required');
const adapter = createTotalToolsPosReadAdapter({
  baseUrl:'https://pos.acceptance.test', apiKey:readKey, fetchImpl:localBridgeFetch(),
});
const context = { businessAccountId:'acceptance', providerId:'total-tools-pos', requestId:'catalog-acceptance' };
const branchId = String(fixture.branchId);
const taxed = await adapter.getProductById(context, String(fixture.products.taxed.id));
assert.equal(taxed.success, true);
assert.equal(taxed.data.pricing[0].taxRate, 0.15);
const line = quoteLine(retailPrice(taxed.data, true), 2);
const total = quoteTotal(line.subtotalMinor, line.taxMinor);
assert.equal(total, 23000);
const zero = await adapter.getInventoryAvailability(context,{productId:String(fixture.products.zero.id),branchId});
assert.equal(zero.success,true);
assert.equal(zero.data[0].status,'out_of_stock');
assert.equal(zero.data[0].quantityAvailable,0);
const listed = await adapter.searchProducts(context,{search:'SC-ACCEPT-ZERO',branchId});
assert.equal(listed.success,true);
assert.equal(listed.data.items.find(x=>String(x.id)===String(fixture.products.zero.id)).metadata.branchStockQty,0);
const hidden = await adapter.getProductById(context,String(fixture.products.hidden.id));
assert.equal(hidden.success,false);
const invalidBranch = await adapter.getInventoryAvailability(context,{productId:String(fixture.products.taxed.id),branchId:'999999999'});
assert.equal(invalidBranch.success,false);
const raw = await fetch(new URL('/api/products/'+fixture.products.taxed.id,httpOrigin),{headers:{'X-API-Key':readKey}});
assert.equal(raw.status,200);
const publicRecord = await raw.json();
for(const key of ['cost','supplier_id','stock_qty','purchase_price']) assert.equal(Object.hasOwn(publicRecord,key),false);
const writeDenied = await fetch(new URL('/api/smartcommerce-orders',httpOrigin),{method:'POST',headers:{'X-API-Key':readKey,'Content-Type':'application/json'},body:'{}'});
assert.equal(writeDenied.status,403);
const taxedOrder = row('taxed',fixture.products.taxed,2,total/100);
const taxResult = await deliverPosOrder(taxedOrder,config(localBridgeFetch()));
assert.equal(taxResult.state,'accepted',JSON.stringify(taxResult));
assert.deepEqual(await inspect(fixture.products.taxed,taxedOrder.websiteEntityId),{stock:3,orders:1,payments:1});
console.log('Actual POS catalogue, dedicated read-key restrictions, branch zero, unpublished product and tax-inclusive settlement parity passed.');

// 1. Duplicate delivery must reconcile to one POS transaction and one stock decrement.
const replayRow = row('replay', fixture.products.replay, 1, 100);
const first = await deliverPosOrder(replayRow, config(localBridgeFetch()));
assert.equal(first.state, 'accepted');
const replay = await deliverPosOrder(replayRow, config(localBridgeFetch()));
assert.equal(replay.state, 'accepted');
assert.equal(replay.posReference, first.posReference);
let evidence = await inspect(fixture.products.replay, replayRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 4, orders: 1, payments: 1 });

// Same external identity with changed intent must not create another transaction.
const changedReplay = structuredClone(replayRow);
changedReplay.payload.expected_pos_total = 200;
changedReplay.payload.items = [{ product_id: fixture.products.replay.id, quantity: 2 }];
const changed = await deliverPosOrder(changedReplay, config(localBridgeFetch()));
assert.equal(changed.state, 'needs_review');
evidence = await inspect(fixture.products.replay, replayRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 4, orders: 1, payments: 1 });

// 2. Lost POST response must reconcile the committed POS order using the same external identity.
const lostRow = row('lost', fixture.products.lost, 1, 120);
const lost = await deliverPosOrder(lostRow, config(localBridgeFetch(true)));
assert.equal(lost.state, 'accepted');
evidence = await inspect(fixture.products.lost, lostRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 4, orders: 1, payments: 1 });

// 3. Concurrent delivery of one logical order must still create one POS transaction.
const concurrentRow = row('concurrent', fixture.products.concurrent, 1, 80);
const concurrentResults = await Promise.all([
  deliverPosOrder(concurrentRow, config(localBridgeFetch())),
  deliverPosOrder(concurrentRow, config(localBridgeFetch())),
]);
assert.ok(concurrentResults.every((result) => result.state === 'accepted'), JSON.stringify(concurrentResults));
assert.equal(new Set(concurrentResults.map((result) => result.posReference)).size, 1);
evidence = await inspect(fixture.products.concurrent, concurrentRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 4, orders: 1, payments: 1 });

// 4. Insufficient stock is a reviewable business rejection with no transaction side effects.
const stockRow = row('stock', fixture.products.stock, 2, 80);
const stockRejected = await deliverPosOrder(stockRow, config(localBridgeFetch()));
assert.equal(stockRejected.state, 'needs_review');
assert.equal(stockRejected.errorCode, 'POS_ORDER_HTTP_409');
evidence = await inspect(fixture.products.stock, stockRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 1, orders: 0, payments: 0 });

// 5. A POS price change after website settlement must be rejected before stock/order mutation.
const priceRow = row('price', fixture.products.price, 1, 50);
await fixtureCommand('set-price', fixture.products.price.id, 60);
const priceRejected = await deliverPosOrder(priceRow, config(localBridgeFetch()));
assert.equal(priceRejected.state, 'needs_review');
assert.equal(priceRejected.errorCode, 'POS_ORDER_HTTP_409');
evidence = await inspect(fixture.products.price, priceRow.websiteEntityId);
assert.deepEqual(evidence, { stock: 5, orders: 0, payments: 0 });

console.log('Live SmartCommerce↔POS acceptance passed: replay, lost response reconciliation, concurrency, stock rejection, and price-drift rejection.');

// Read-only pricing parity: an actual branch tier differs from unscoped item price.
await fixtureCommand('set-branch-tier',fixture.branchId,10);
const detailAtBranch=await adapter.getProductById(context,String(fixture.products.taxed.id),branchId);
const tierCatalogue=await adapter.searchProducts(context,{search:'SC-ACCEPT-TAXED',branchId});
assert.equal(detailAtBranch.success,true);
assert.equal(tierCatalogue.success,true);
const tierProduct=tierCatalogue.data.items.find(x=>String(x.id)===String(fixture.products.taxed.id));
assert.equal(detailAtBranch.data.pricing[0].listPrice,110);
assert.equal(tierProduct.pricing[0].listPrice,110);
assert.equal(detailAtBranch.data.pricing[0].metadata.branchId,branchId);
assert.equal(tierProduct.pricing[0].metadata.branchId,branchId);
assert.equal((await adapter.getProductById(context,String(fixture.products.taxed.id))).data.pricing[0].listPrice,100);
assert.equal((await adapter.getProductById(context,String(fixture.products.taxed.id),'999999999')).success,false);
console.log('Actual POS branch-tier brochure/detail parity passed: base 100; branch 110; invalid branch rejected.');

const {handlePlatformRestRequest}=await import('../src/backend/platformRestApi.ts');
const routed=await handlePlatformRestRequest(new Request('https://internal.invalid/api/platform/products/'+fixture.products.taxed.id+'?branchId='+branchId,{headers:{'x-business-account-id':context.businessAccountId,'x-provider-id':context.providerId}}),{
  getProductById:(_request,productId,requestedBranch)=>adapter.getProductById(context,productId,requestedBranch),
});
const routedBody=await routed.json();
assert.equal(routedBody.success,true,JSON.stringify(routedBody));
assert.equal(routedBody.data.pricing[0].listPrice,110);
assert.equal(routedBody.data.pricing[0].metadata.branchId,branchId);
