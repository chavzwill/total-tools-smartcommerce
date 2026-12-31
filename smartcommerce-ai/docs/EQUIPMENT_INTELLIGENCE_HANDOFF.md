# SmartCommerce equipment intelligence — connected inventory onboarding

The 2040 equipment workspace is a view of the merchant's real published catalogue, not a second catalogue that can invent sellable stock. The read adapter is POS-authoritative. The website may supplement exact products with merchant-approved technical metadata; it cannot use that metadata to set selling prices, create stock, create a rental asset, or grant payment/settlement authority.

## Enable safely

1. Keep the connected deployment's existing server-side POS configuration. Do not place POS credentials or the equipment manifest in VITE-prefixed variables, client code, public repositories, or a design preview.
2. Read/export the merchant's published product records: exact product ID, SKU, brand, category, model/variant, OEM part number, existing service flags and approved product image URLs. Exclude customers, payment data, employee data and credentials. Export branch pricing and availability separately from the authoritative provider if needed for reconciliation.
3. Obtain merchant-authorized technical documentation and image rights. Review each exact model and variant, its compatible OEM numbers, assembly/diagram references, and service eligibility. A family name or visually similar machine does not establish fitment.
4. Provide an optional JSON manifest through the **server-only** SMARTCOMMERCE_EQUIPMENT_INTELLIGENCE_JSON configuration (local Vite middleware or the platform runtime). It is scoped to a business account and provider and uses exact POS product ID + SKU. Increment the revision when reviewed mappings change. Never populate it with invented data. An empty configuration means no additional enrichment; a malformed configuration is rejected rather than partially applied.
5. In a private read-only connected staging environment, reconcile the attached source counts, each sampled SKU, branch stock and currency against the POS, including zero stock, absent prices and unsupported services. Inspect model/variant links and component hotspots against the authorized source. Verify that missing records, conflicting identities and failed pages do not become apparently valid products or recommendations.
6. Track mapping coverage: published SKU count, exact model identities, confirmed fitment records, approved assembled/exploded image pairs, repair eligibility and rental source coverage. Review unresolved records before release.

## Version 1 example (illustrative placeholders only)

```json
{
  "schemaVersion": 1,
  "revision": "reviewed-2026-12-30",
  "businessAccountId": "EXACT_BUSINESS_ACCOUNT_ID",
  "providerId": "EXACT_PROVIDER_ID",
  "entries": [
    {
      "productId": "MACHINE_EXACT_POS_ID",
      "sku": "MACHINE_EXACT_POS_SKU",
      "kind": "machine",
      "brand": "Manufacturer",
      "family": "Pumps",
      "model": "MODEL-123",
      "variant": "REV-A",
      "repairable": true,
      "sourceTitle": "Merchant-approved model documentation",
      "sourceUrl": "https://example.invalid/model-documentation",
      "diagram": {
        "image": "https://example.invalid/exploded-model.png",
        "assembledImage": "https://example.invalid/assembled-model.png",
        "sourceTitle": "Approved exact-model diagram",
        "sourceUrl": "https://example.invalid/model-documentation",
        "hotspots": [{"assembly": "Pump assembly", "x": 50, "y": 42}]
      }
    },
    {
      "productId": "PART_EXACT_POS_ID",
      "sku": "PART_EXACT_POS_SKU",
      "kind": "part",
      "brand": "Manufacturer",
      "family": "Pumps",
      "oemPartNumber": "OEM-123",
      "compatibleModels": ["MODEL-123"],
      "variant": "REV-A",
      "assembly": "Pump assembly",
      "reference": "12",
      "sourceTitle": "Merchant-approved parts list",
      "sourceUrl": "https://example.invalid/parts-list"
    }
  ]
}
```

A machine entry requires a model; a part entry requires a compatible model list, assembly and OEM number. Variant scope must be reviewed explicitly. Diagram positions are percentages from the top-left of the exploded image. HTTPS source/image URLs must be authorized, stable and appropriate for storefront access. The manifest does not certify provenance on its own; a merchant must review it. No guessed diagrams are substituted in connected mode. Without an approved exploded view the UI falls back to available safe product/assembly information. Explicit POS denial of repair takes precedence; a missing service flag is unconfirmed, not an appointment promise.

## Authority and scale

- Products, supported offer types, prices, stock and branches remain provider data. The same normalized projection is used across homepage and branch catalogue. Exact verified stock is required for reliable availability statements. Duplicate identities and contradictory part data are not accepted as exact fitment.
- The read-only catalogue collector bounds discovery to 100 pages/10,000 records (whichever is reached first) and surfaces errors rather than displaying a truncated snapshot as complete. Those are interim limits, not a claim of big-box catalogue capacity. Enterprise rollout requires indexed, paginated, server-side search and merchant-scoped storage with incremental sync/reconciliation instead of a full client-side snapshot or oversized environment variable.
- The versioned manifest is a small-catalogue onboarding and validation mechanism. For production at scale, use a governed merchant-scoped enrichment repository with revision history, validation results and atomic publication.
- Existing POS read adapter does not supply a live rental fleet calendar, rental booking mutations, or a live repair-job booking/status integration. The workspace must distinguish these unsupported/unconfirmed capabilities from actual availability. Connect separate authoritative service endpoints and verify scheduling, reservations and repair acceptance before enabling those transactions.
- No live inventory credentials or merchant-approved model mapping were attached during the implementation test. Runtime tests use controlled POS-shaped data; the design preview remains illustrative. Production data reconciliation and service integrations are separate acceptance gates.

## Indexed technical model onboarding
For a retailer-scale catalogue, use [INDEXED_CATALOGUE_AND_SERVICE_PROVIDER_V1.md](INDEXED_CATALOGUE_AND_SERVICE_PROVIDER_V1.md) and [EQUIPMENT_MODEL_ONBOARDING_V1.md](EQUIPMENT_MODEL_ONBOARDING_V1.md). The provider reference now supports approved model-level diagrams and technical component graphs independently of inventory SKUs, a review/audit CLI, and atomic indexed publication. The legacy environment overlay remains available for existing integrations.
