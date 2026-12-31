# Indexed discovery and service reads — V1 integration handoff

This rollout is **opt-in**. The existing Total Tools product endpoint in the reference POS returns an unpaged array, even when page/limit are supplied. Do not pass that off as indexed discovery. The existing storefront remains on its previous integration until the merchant certifies the new endpoints. No actual retailer inventory, fleet, or repairs were connected during this milestone.

## Catalogue discovery

The production storefront's Products, Search and Category routes have an indexed mode. Each page requests at most 24 products, with next/previous controls, provider-side textual search, exact category and brand, rental-offered filter, and provider ordering. Filters operate across the provider result, not just the current page. The existing assistant and photo-product-match bounded search requests also use native discovery when the server flag is enabled; they never download a legacy full list for those queries. The homepage loads a maximum of 48 featured records in this mode, explicitly distinguished from the entire catalogue. Product detail and saved/compared/guest-cart items can hydrate exact product IDs independently of that featured list. Checkout remains independently provider-validated. Equipment workspace and parts-finder full fitment traversal are still legacy bounded flows and are not certified for an enterprise-size catalogue; migrate them to dedicated exact-model and OEM queries before enabling this feature for a large production retailer.

The merchant must provide a **GET** `/api/smartcommerce/v1/catalogue` under its configured, hardened POS base URL. This is a new provider protocol, not an endpoint assumed to exist on the current POS. Use the same scoped server-side read credential. Derive authorized business/provider scope from the credential; reject mismatched requested scope instead of trusting caller-supplied query params.

Query:
- `businessAccountId`, `providerId`: exact authorized context
- `pageSize`: integer 1–48
- `sort`: `best` or `name`
- Optional `search` (max 300 chars), `categoryId`, exact `brand`, `branchId`, `sku`, `barcode`, `rentable=true`
- `cursor` and `snapshotRevision`: absent on first read; both required on continuation.

Response example (illustrative only):
```json
{
  "schemaVersion": 1,
  "scope": {
    "businessAccountId": "EXACT_BUSINESS",
    "providerId": "EXACT_PROVIDER",
    "pageSize": 24,
    "sort": "best",
    "search": "pump",
    "branchId": "EXACT_BRANCH"
  },
  "snapshotRevision": "catalogue-r42",
  "items": [{
    "id": "EXACT_POS_PRODUCT_ID",
    "sku": "EXACT_POS_SKU",
    "name": "Approved product name",
    "active": 1,
    "online_available": 1,
    "branch_id": "EXACT_BRANCH",
    "category_id": "EXACT_CATEGORY",
    "brand_name": "Approved brand",
    "price": 100
  }],
  "hasNextPage": false,
  "total": 1
}
```
The scope echoes **all and only** normalized request fields, with numbers and booleans as JSON primitives. The provider may omit total; never guess. Include a stable revision and signed, opaque, query-and-revision-bound continuation cursor (max 512 characters), only when another page exists. Revision must change when published index membership or displayed catalogue facts change. Do not reuse revision IDs. Use stable deterministic unique ordering with keyset continuation. Reject obsolete revisions and malformed or mismatched cursors. Never expose unpublished entries, duplicate IDs, records in another branch, costs, customer data, or internal fields. Provider products must use string IDs and SKUs, explicit publication flags, and scope-specific public POS price fields. The website validates these and fails closed instead of falling back to a full list.

An indexed catalogue revision is not a live stock guarantee. Indexed branch stock is intentionally discarded as availability evidence; visible branch cards perform bounded exact product/branch checks. Provider-listed catalogue pricing is not a settlement guarantee; existing product detail and checkout revalidation remain authoritative. Sort and advanced facets (cross-currency price, live availability ranges, structured fitment attributes) need provider-native global semantics before adding those controls to this mode.

### Working reference and scale test

`provider-reference/catalogue-index.mjs` is a standalone Node 22+ SQLite reference for a single merchant-scoped read index. It builds a real full-text and B-tree index, performs bounded keyset reads, signs cursors with HMAC, pins revisions during reads, projects only allowed public fields, and atomically publishes or rolls back a revision. It accepts an iterable of authorized POS **public** product rows, not an unfiltered employee export. Use separate online rows and explicitly branch-scoped rows for each authorized location; exact branch browsing never borrows online stock.

This is reference integration code, not a production POS deployment. Persistent deployments must configure a stable secret cursor key, publish revisions from a governed reconciliation feed, choose suitable durable storage and concurrency strategy, and enforce access/rate limits outside the index. SQLite full snapshot publication is atomic but not incremental; high-volume ongoing synchronization, distributed replicas, full catalogue reconciliation and performance under concurrent traffic still require certification. Public projections must be merchant-approved before ingestion. Run `node tests/indexed-provider-regression.mjs`: it creates a synthetic 250,000-product index in memory, including an additional branch projection. It then exercises actual SmartCommerce adapter queries, exact SKU outside the first page, FTS, cursors, stale revisions and atomic rollback. No live retailer data or paid infrastructure is required.

### Configuration

Set these on private staging only after the merchant implements and verifies the corresponding native endpoint:

- Server: `SMARTCOMMERCE_POS_INDEXED_CATALOGUE_V1=1`
- Frontend build: `VITE_SMARTCOMMERCE_INDEXED_CATALOGUE_V1=1` (non-secret capability switch)
- Server: `SMARTCOMMERCE_POS_SERVICE_READS_V1=1`, independently for the service contracts below.

Existing merchant POS URL, account/provider context, read credential and server-side equipment enrichment configuration remain the authority. Do not put credentials in frontend variables. A failed V1 request never falls back to a silently truncated legacy result.

## Rental and repair provider reads

These are **separate** opt-in read endpoints; no reservation, customer eligibility determination, repair acceptance or private job status is authorized by these read contracts. Existing protected operations remain unsupported on the read-only adapter.

### Fleet: GET /api/smartcommerce/v1/rental-assets
Scope: businessAccountId, providerId, page, pageSize (1–200), optional productId, branchId, status and cursor. Return `schemaVersion:1`, exact typed scope, `items`, `hasNextPage`, optional total and nextCursor if more. Fleet payload includes only published assets with exact asset ID, product ID, branch ID, public name, status and zero or one unambiguous public rate plan (currency, daily/weekly/monthly/deposit amounts where supplied, optional duration and tax status; non-negative amounts). No serial numbers, asset tags, customer details, contracts or private notes. Asset status is not date availability.

### Asset: GET /api/smartcommerce/v1/rental-assets/:id
Echo typed scope including rentalAssetId. Return `schemaVersion:1`, scope, and `asset` with the fleet fields above. Never substitute another asset.

### Calendar: GET /api/smartcommerce/v1/rental-availability
Scope: businessAccountId, providerId, **exact productId and branchId**, optional exact rentalAssetId, startDate and endDate (ISO calendar dates or canonical UTC instants), integer quantity 1–999. End must be after start; maximum interval 366 days. Provider must consult its authoritative fleet allocation, maintenance and booking/hold calendar. The public read request excludes customer identity; it cannot determine customer eligibility. Define calendar dates in the merchant's configured timezone and use the merchant's agreed end-exclusive interval semantics. Return `schemaVersion:1`, exact typed scope, fresh UTC `checkedAt` (within two minutes), and `availability`: exact productId, branchId, optional rentalAssetId, integer quantityAvailable and consistent `in_stock` or `out_of_stock` status. A single asset has capacity at most one. The result is a date check, never a reservation or guarantee. Invalid or mismatched dates, stale evidence and unknown location fail closed.

### Repair catalogue: GET /api/smartcommerce/v1/repair-catalogue
Return `schemaVersion:1`, scope (businessAccountId/providerId), `items` of public published entries with exact ID, toolType, commonIssues (array), startingPrice, currency and turnaround, `hasNextPage:false`. The legacy repair UI currently represents JMD; V1 rejects other currencies rather than interpreting them as JMD. A starting price or turnaround is informational and not a diagnosis or accepted appointment. Private repair-job tracking needs an authenticated customer-owned lookup/authorized status endpoint; never expose it through the public repair catalogue.

## Rollout checklist

- Verify the real provider implements exact scoped endpoints, native indexed query plan and stable revision/cursor semantics.
- Reconcile sample SKUs and branches, unpublished records, actual stock, currencies, model/part fitment, and equipment diagrams.
- Connect actual rental allocation and maintenance data. Test date overlap, simultaneous reservations, hold expiry, branch transfer, customer eligibility, cancellation and server-authorized acceptance before any booking mutation is enabled.
- Connect customer-owned repair status and service scheduling under authenticated authorization, not the public read API.
- Migrate equipment, fitment, and rental fleet discovery to bounded indexed model/OEM queries and incremental publication; verify responsive mobile behavior and concurrent production-like load.
- Only then enable the flag for larger connected storefronts. Preserve the existing unmodified deployment until certification.

## Exact equipment and parts discovery (opt-in)
Configure both server flags `SMARTCOMMERCE_POS_INDEXED_CATALOGUE_V1=1` and `SMARTCOMMERCE_POS_EQUIPMENT_V1=1`, plus corresponding frontend flags `VITE_SMARTCOMMERCE_INDEXED_CATALOGUE_V1=1` and `VITE_SMARTCOMMERCE_EQUIPMENT_V1=1`, only once the POS has implemented and certified the following contract. Existing rental read certification is independently required for native exact asset and date checks. No production flags or provider connections are changed here.

- `GET /api/smartcommerce/v1/catalogue` adds optional `equipmentKind=machine|part`, echoed in scope and bound to the signed continuation. Publish reviewed explicit `equipment_kind` on relevant products. Other model-number products must not be automatically classified as equipment.
- `GET /api/smartcommerce/v1/equipment-fitment`: one of `fitmentProductId` (exact online machine) or `fitmentModelKey` (canonical normalized brand, equipment family, model, variant joined with `::`; empty variant is distinct), plus exact businessAccountId and providerId. Return schemaVersion 1, exact scope, snapshotRevision, complete:true, modelKey (null only for an unmapped exact machine), items (all online machine and explicit part relationship rows for the exact model), oemClaims (one `{brand,partNumber,count}` per returned explicit OEM identity). Count all public online product IDs across the published revision, even if not members of the queried model. Do not count duplicates due to branch rows; exclude unpublished items; no arbitrary SKU fallback. The index and closure must come from the same atomic publication. Reject oversized closures (>512) rather than silently omitting parts. Production providers with larger closures need a separately certified complete-graph pagination protocol.
- Publish explicit `brand_name`, `equipment_family`, `model_number` (machine), `model_variant`, `manufacturer_part_number` and `compatible_models` (part, explicit delimited model list), and approved assembly/reference fields. No inferred fitment from a generic part model. Publish reviewed intelligence overlay identity into the index before enabling. Approved diagrams remain separately sourced/verified; absence of one does not justify a generic exploded picture labeled as exact.
- The reference SQLite implementation creates equipment-kind, exact model-membership, and global OEM-claim indexes at publication. For a persisted database created with an earlier version, publish a new revision before enabling equipment reads; existing rows will not magically acquire reviewed classifications.
- Browser uses a bounded 24-item search and loads one exact closure. A globally ambiguous OEM is displayed as reference only, without an attached sellable SKU. An absent/unverified contract shows an explicit error, not a legacy scan. Rental workspace queries exact product-linked fleet pages only (up to 480 assets), validates dates against exact scope and opens a fresh exact asset review. The general rental directory still uses its existing snapshot when explicitly opened; native equipment routes no longer trigger an eager full-fleet download. Reservation writes remain governed by existing provider authority.
- The synthetic regression is not a live POS certification. Real catalogues require approved mappings, exact branch availability, assets, and diagrams before rollout.

## Technical model reference publication and directory
See [EQUIPMENT_MODEL_ONBOARDING_V1.md](EQUIPMENT_MODEL_ONBOARDING_V1.md) for the governed offline import/review workflow, model-only reference graphs, exact model diagram handling, searchable model/OEM directory, and additional provider endpoint. This layer is optional to existing exact-fitment reads, but required for model-directory discovery.
