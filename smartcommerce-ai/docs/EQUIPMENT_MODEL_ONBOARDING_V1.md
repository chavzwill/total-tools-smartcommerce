# SmartCommerce — governed technical model onboarding (V1)

The public inventory and the technical model are different things. A merchant may offer a machine, parts, repairs, rentals, or a subset. An approved model reference may exist without a retail SKU. The technical graph provides identification and approved visual evidence, not commercial availability. A real machine price, stock quantity, rental asset and service eligibility remain the provider's responsibility.

## Visual equipment intelligence studio

The staff Operations portal now has **Equipment Intelligence** (route `#/operations/equipment-intelligence`). Access is governed by the existing POS staff inventory-edit permission. The studio does not grant a new publication permission or modify live records.

For an independent local staging environment, run from the `smartcommerce-ai` directory with Node 22.17+ (SQLite support required; Node 24 recommended):

```sh
npm ci
npm run equipment:studio
```

Open the exact loopback link printed by the server. The per-launch token is private; do not share it, expose the port, or deploy the local server publicly. This local mode is independent of the POS login and must only run on an authorized operator's computer.

1. Import the public provider export (up to 100 MB / 500,000 projection rows). Only the allowlisted public fields and scalar values are accepted. The staff portal checks the tenant/provider scope. The raw inventory is handled by a browser worker and is not uploaded to the retailer website.
2. Create or resume a technical model review. Enter exact model identity, source evidence, components and assembly relationships. Use licensed local PNG/JPEG/WebP images for placement previews, or explicitly load approved hosted images. Enter approved HTTPS image URLs for the assembled and exploded evidence that will be published. Local image previews are not hosted or included in the review file. Click the selected exploded image or enter percentage coordinates to position named assembly hotspots.
3. Search actual published online IDs/SKUs and confirm explicit model/part identity. The worker calculates the same SHA-256 fingerprint used by the provider publisher. No automatic compatibility approval.
4. Run a complete audit, resolve blocked links, give the review a unique approval revision, and attest to evidence accuracy and rights. Export the reviewed JSON or a resumable draft. Any model, link or catalogue change invalidates the final audit.
5. In the **localhost-only studio**, build a staging index after validation and download the actual SQLite catalogue. The local server rechecks scope, review, attestation and public fields before transactional publication. Its private temporary directory is printed at startup. Download and retain the index as appropriate; stop the server with Ctrl+C. Invalid publications preserve the previous index. In the staff portal, hand the reviewed package to the already authorized POS operator for the CLI/provider workflow below instead.

No live inventory, real service availability, customer accounts, prices, reservations, POS publication or live storefront deployment is affected by the studio. A real provider export and authorized manufacturer assets are needed for retailer acceptance; local regression tests use synthetic inputs, not retailer data.

## Retailer workflow

Use merchant-authorized manufacturer/distributor documentation and licensed images. Do not collect unapproved source material or assume that similarly named machines are compatible.

1. Export the merchant's **published public projection**, JSON object `{businessAccountId, providerId, revision, rows}`. Rows have the same safe fields required by the indexed provider contract. Do not export customer, employee, cost, payment, credential or internal notes data. Use persistent product IDs and SKUs, including branch rows as separate projections.
2. Create a private review file with schema below. Technical model records are deliberately independent of the POS. The exact key is normalized `brand::equipment family::model::variant`; an empty variant is not a wildcard. Each part has its OEM number, assembly, optional parent in that assembly, diagram reference and source. The diagram is an approved assembled/exploded image pair where both images are available; hotspot coordinates identify named assemblies. Model-only parts remain reference-only.
3. Audit exact matches against the export. Candidates are suggestions for human review, not automatic links. `inspect` prints the identity fingerprint for any specific published online ID, even if it lacks technical fields.
4. Add explicit links for reviewed machine/part SKUs. Fingerprints bind identity fields (name, SKU, brand, equipment classification, model, OEM, etc.); a reused SKU or contradictory branch identity blocks publication. Price and stock changes alone do not invalidate a link. Part links require an OEM and assembly in every approved target model. Existing explicit conflicting POS fields are never overwritten.
5. Run audit again. Resolve every blocked row before publication. Then publish into a **local reference index / isolated staging**; integrate the POS-side endpoint implementation separately. The reference tool has no production writes, network fetches, or deployment actions.

```sh
node provider-reference/equipment-onboarding.mjs audit public-export.json approved-review.json
node provider-reference/equipment-onboarding.mjs inspect public-export.json EXACT_PRODUCT_ID
node provider-reference/equipment-onboarding.mjs publish public-export.json approved-review.json staging-index.sqlite new-publication-revision
```

Example review schema. All values are illustrative placeholders, not real mappings; the fingerprint must be copied from the actual audit/inspect result.

```json
{
  "schemaVersion": 1,
  "businessAccountId": "YOUR_BUSINESS",
  "providerId": "YOUR_PROVIDER",
  "approvalRevision": "your-reviewed-technical-revision",
  "models": [{
    "brand": "Example Manufacturer",
    "equipmentType": "Pumps",
    "model": "P100",
    "variant": "B",
    "source": {
      "title": "Authorized P100-B documentation",
      "url": "https://example.invalid/authorized-manual",
      "sourceType": "manufacturer",
      "checkedAt": "2026-12-31"
    },
    "parts": [{
      "partNumber": "OEM-100",
      "name": "Seal",
      "assembly": "Pump housing",
      "reference": "12"
    }],
    "diagram": {
      "image": "https://example.invalid/approved-exploded.png",
      "assembledImage": "https://example.invalid/approved-assembled.png",
      "sourceTitle": "Approved P100-B diagram",
      "sourceUrl": "https://example.invalid/authorized-manual",
      "hotspots": [{"assembly": "Pump housing", "x": 40, "y": 55}]
    }
  }],
  "links": [{
    "productId": "EXACT_PART_ID",
    "sku": "EXACT_PART_SKU",
    "expectedIdentity": "COPY_SHA256_FROM_AUDIT",
    "kind": "part",
    "modelKeys": ["example manufacturer::pumps::p100::b"],
    "oemPartNumber": "OEM-100",
    "assembly": "Pump housing"
  }]
}
```

Machine links have `kind: "machine"`, exactly one `modelKeys` member, and no OEM or assembly fields. Part links can target multiple reviewed models within the existing provider contract's same brand/family/variant scope. Cross-variant or cross-brand SKU links are rejected; a broader explicit many-to-many compatibility protocol is future work. Unsupported combinations remain technical reference records rather than guessed compatible stock.

## New provider reads

Same tenant/revision/opt-in as indexed equipment. The existing exact fitment response may carry `referenceModel`: the validated model and its technical parts and approved diagram. The model key must exactly match the requested/published closure. It must not contain product IDs, stock, prices or arbitrary metadata. A model without commercial members can return `items: []` and its valid reference. Global OEM uniqueness and explicitly approved commercial fitment still control SKU attachment. Contradictory known technical assembly metadata fails closed.

`GET /api/smartcommerce/v1/equipment-models` accepts businessAccountId, providerId, pageSize (1–48), optional search, and cursor/snapshotRevision together. Return `schemaVersion:1, scope, snapshotRevision, models, hasNextPage, nextCursor?`. Each summary has modelKey, brand, equipmentType, model, optional variant, componentCount, diagramAvailable, optional approved assembledImage. Search covers model identity and reference component names/OEM numbers using a separate FTS index. Continuations bind to query, tenant and revision. Gateway maps this into an empty commerce item page with `fitmentModels` and `discoveryMode:"model-reference-v1"`. UI shows these in the Model diagrams tab; they are not products. Existing provider versions may omit referenceModel; the new directory requires the new endpoint.

## Safety and limits

- Atomic publication of catalogue records, technical model graph, model search index and coverage audit. Prior revision remains intact if validation fails. The local audit stores source and approval revision and numeric coverage metrics, not reviewer identity or private raw exports. It does not constitute source-document licensing or signature verification.
- No auto-inferred model, part, repair eligibility, price, stock or reservation. Explicit proof is required. The technical reference can list components not in stock, which remain reference-only; do not label them "out of stock" unless provider stock evidence exists.
- Each reference graph permits up to 1,024 technical parts and 750 KB serialized data; commercial closure still capped at 512. Oversized records fail, never truncate. For very large machines, implement certified assembly-level paging. The reference index publishes full snapshots; a live production provider should implement incremental publication and certification.
- The CLI consumes an already approved public JSON export in memory. Larger production catalogues should use provider-side staging tables and transactional streaming ingestion. The Equipment Intelligence Studio now supports local review. A live POS connection and provider publication certification are still required.
- Existing environment-variable overlay remains compatible, but the approved graph and model directory remove the need to duplicate the same diagram in every SKU record.
