import type { Product } from "../types";
import type { ReferenceFitmentModel, ReferenceFitmentSource } from "../data/partsReferenceCatalog";

const BRAND_FIELDS = ["Brand", "Manufacturer", "Make"] as const;
const EQUIPMENT_TYPE_FIELDS = ["Equipment Type", "Machine Type", "Equipment Family", "Machine Family"] as const;
const MODEL_FIELDS = ["Model", "Equipment Model", "Machine Model"] as const;
const COMPATIBLE_MODEL_FIELDS = [
  "Compatible Models",
  "Compatible Model",
  "Fits Models",
  "Fits Model",
  "Equipment Models",
  "Machine Models",
  "Model Compatibility",
] as const;
const VARIANT_FIELDS = ["Model Variant", "Variant", "Revision", "Equipment Revision"] as const;
const ASSEMBLY_FIELDS = ["Assembly", "Assembly Group", "Parts Group", "Part Group", "System", "Component Group"] as const;
const PART_NUMBER_FIELDS = ["OEM Part Number", "Manufacturer Part Number", "Part Number", "MPN"] as const;
const PARENT_PART_FIELDS = ["Parent Part Number", "Parent OEM Part Number", "Parent Part", "Parent Component"] as const;
const REFERENCE_FIELDS = ["Diagram Reference", "Reference", "Position", "Illustration Reference"] as const;
const RECORD_TYPE_FIELDS = ["Item Type", "Product Type", "Record Type", "Catalog Type"] as const;

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

const splitList = (value: string) =>
  value
    .split(/[\n,;|]+/)
    .map((item) => item.trim())
    .filter(Boolean);

function valuesFor(product: Product, aliases: readonly string[]) {
  const aliasKeys = new Set(aliases.map(normalize));
  return Object.entries(product.specs || {})
    .filter(([key, value]) => aliasKeys.has(normalize(key)) && String(value || "").trim())
    .map(([, value]) => String(value).trim());
}

function readFirst(product: Product, aliases: readonly string[]) {
  const values=valuesFor(product,aliases);
  return new Set(values.map(normalize)).size===1?values[0]:"";
}

function readList(product: Product, aliases: readonly string[]) {
  const groups=valuesFor(product,aliases).map(splitList);
  if(new Set(groups.map(group=>[...new Set(group.map(normalize))].sort().join("|"))).size>1)return [];
  return groups[0]?Array.from(new Set(groups[0])):[];
}

function fallbackEquipmentType(product: Product, partLike: boolean) {
  const candidates = [product.subcategory, product.category, product.department]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (!partLike) return candidates[0] || "Equipment";
  return candidates.find((value) => !/\b(parts?|spares?|components?)\b/i.test(value)) || "Equipment";
}

function isPartLike(product: Product) {
  const recordType = readFirst(product, RECORD_TYPE_FIELDS);
  const partNumber = readFirst(product, PART_NUMBER_FIELDS);
  const compatibleModels = readList(product, COMPATIBLE_MODEL_FIELDS);
  const tags = product.tags.map(normalize);
  return (
    /\b(part|spare|replacement|component|assembly)\b/i.test(recordType) ||
    Boolean(partNumber) ||
    compatibleModels.length > 0 ||
    /\b(parts?|spares?)\b/i.test(product.category) ||
    tags.some((tag) => tag === "part" || tag === "parts" || tag === "spare part" || tag === "replacement part")
  );
}

export type FitmentPart = {
  product?: Product;
  name: string;
  partNumber: string;
  parentPartNumber?: string;
  assembly: string;
  reference?: string;
  source?: ReferenceFitmentSource;
};

export type EquipmentModelFitment = {
  key: string;
  brand: string;
  equipmentType: string;
  model: string;
  variant?: string;
  machineProducts: Product[];
  parts: FitmentPart[];
};

export type BrandFitmentSummary = {
  brand: string;
  equipmentTypes: number;
  models: number;
  parts: number;
};

export type PartsFitmentIndex = {
  brands: BrandFitmentSummary[];
  models: EquipmentModelFitment[];
};

export type FitmentSearchHit =
  | {
      kind: "model";
      key: string;
      brand: string;
      equipmentType: string;
      model: string;
      variant?: string;
      label: string;
      detail: string;
    }
  | {
      kind: "part";
      key: string;
      brand: string;
      equipmentType: string;
      model: string;
      variant?: string;
      assembly: string;
      part: FitmentPart;
      label: string;
      detail: string;
    };

export type FitmentPartNode = {
  part: FitmentPart;
  children: FitmentPartNode[];
};

export function modelKey(brand: string, equipmentType: string, model: string, variant = "") {
  return [brand, equipmentType, model, variant].map(normalize).join("::");
}

function partIdentity(part: FitmentPart) {
  return `${part.product?.id || "reference"}::${normalize(part.partNumber)}::${normalize(part.assembly)}`;
}

export function buildPartsFitmentIndex(products: Product[], references: ReferenceFitmentModel[] = [], scopedModelKey?:string): PartsFitmentIndex {
  const models = new Map<string, EquipmentModelFitment>();

  const ensureModel = (brand: string, equipmentType: string, model: string, variant = "") => {
    const key = modelKey(brand, equipmentType, model, variant);
    const existing = models.get(key);
    if (existing) return existing;
    const created: EquipmentModelFitment = {
      key,
      brand,
      equipmentType,
      model,
      variant: variant || undefined,
      machineProducts: [],
      parts: [],
    };
    models.set(key, created);
    return created;
  };

  references.forEach((referenceModel) => {
    const fitment = ensureModel(
      referenceModel.brand,
      referenceModel.equipmentType,
      referenceModel.model,
      referenceModel.variant || ""
    );
    referenceModel.parts.forEach((referencePart) => {
      const part: FitmentPart = {
        name: referencePart.name,
        partNumber: referencePart.partNumber,
        parentPartNumber: referencePart.parentPartNumber,
        assembly: referencePart.assembly,
        reference: referencePart.reference,
        source: referencePart.source || referenceModel.source,
      };
      const duplicate = fitment.parts.some(
        (candidate) =>
          normalize(candidate.partNumber) === normalize(part.partNumber) &&
          normalize(candidate.assembly) === normalize(part.assembly)
      );
      if (!duplicate) fitment.parts.push(part);
    });
  });

  // A governed reference fitment may be enriched by commerce data without
  // forcing the POS to duplicate compatibility metadata. The join is exact
  // and fail-closed: brand + explicit OEM/manufacturer part number must match,
  // and exactly one commerce product may claim that identity.
  const commercePartsByIdentity = new Map<string, Product[]>();
  products.forEach((product) => {
    const brand = readFirst(product, BRAND_FIELDS);
    const partNumber = readFirst(product, PART_NUMBER_FIELDS);
    if (!brand || !partNumber) return;
    const key = `${normalize(brand)}::${normalize(partNumber)}`;
    const matches = commercePartsByIdentity.get(key) || [];
    matches.push(product);
    commercePartsByIdentity.set(key, matches);
  });

  models.forEach((fitment) => {
    fitment.parts.forEach((part, index) => {
      if (part.product) return;
      const key = `${normalize(fitment.brand)}::${normalize(part.partNumber)}`;
      const matches = commercePartsByIdentity.get(key) || [];
      if (matches.length !== 1||matches[0].equipmentIntelligenceStatus==="conflict"||scopedModelKey!==undefined) return;
      fitment.parts[index] = { ...part, product: matches[0] };
    });
  });

  const explicitPartClaims=new Map<string,Set<string>>();
  products.forEach((product) => {
    if(product.equipmentIntelligenceStatus==="conflict")return;
    const brand = readFirst(product, BRAND_FIELDS);
    if (!brand) return;

    const partLike = isPartLike(product);
    const equipmentType =
      readFirst(product, EQUIPMENT_TYPE_FIELDS) || fallbackEquipmentType(product, partLike);
    const variant = readFirst(product, VARIANT_FIELDS);

    if (partLike) {
      const compatibleModels = readList(product, COMPATIBLE_MODEL_FIELDS);
      if(valuesFor(product,COMPATIBLE_MODEL_FIELDS).length&&!compatibleModels.length)return;
      // A spare part’s own generic Model field is not compatibility evidence.
      const explicitModel = readFirst(product, ["Equipment Model","Machine Model"]);
      const targetModels = compatibleModels.length ? compatibleModels : explicitModel ? [explicitModel] : [];
      if (!targetModels.length) return;

      const part: FitmentPart = {
        product,
        name: product.name,
        partNumber: readFirst(product, PART_NUMBER_FIELDS) || product.sku,
        parentPartNumber: readFirst(product, PARENT_PART_FIELDS) || undefined,
        assembly: readFirst(product, ASSEMBLY_FIELDS) || "Other parts",
        reference: readFirst(product, REFERENCE_FIELDS) || undefined,
      };

      // An explicit compatibility record still cannot pick a sellable SKU
      // if more than one catalogue product claims the same brand/OEM.
      const oem=readFirst(product,PART_NUMBER_FIELDS);
      const identity=oem?`${normalize(brand)}::${normalize(oem)}`:"";
      if(identity&&(commercePartsByIdentity.get(identity)?.length||0)>1||scopedModelKey!==undefined&&(!identity||product.equipmentOemClaimCount!==1))part.product=undefined;
      targetModels.forEach((model) => {
        const fitment = ensureModel(brand, equipmentType, model, variant);
        const claimKey=fitment.key+"::"+normalize(part.partNumber)+"::"+normalize(part.assembly);
        const claims=explicitPartClaims.get(claimKey)||new Set<string>();
        claims.add(product.id);explicitPartClaims.set(claimKey,claims);
        const existingIndex = fitment.parts.findIndex(
          (candidate) =>
            normalize(candidate.partNumber) === normalize(part.partNumber) &&
            normalize(candidate.assembly) === normalize(part.assembly)
        );
        if (existingIndex >= 0) {
          const existing = fitment.parts[existingIndex];
          const sameCommerce=!existing.product||!part.product||existing.product.id===part.product.id;
          fitment.parts[existingIndex] = {
            ...existing,
            ...part,
            ...(scopedModelKey!==undefined&&existing.source?{name:existing.name,assembly:existing.assembly,partNumber:existing.partNumber,parentPartNumber:existing.parentPartNumber,reference:existing.reference}:{}),
            product:sameCommerce&&claims.size===1?part.product:undefined,
            source: existing.source || part.source,
          };
        } else {
          fitment.parts.push(part);
        }
      });
      return;
    }

    const model = readFirst(product, MODEL_FIELDS);
    if (!model) return;
    const fitment = ensureModel(brand, equipmentType, model, variant);
    if (!fitment.machineProducts.some((candidate) => candidate.id === product.id)) {
      fitment.machineProducts.push(product);
    }
  });

  const modelList = Array.from(models.values()).filter(m=>scopedModelKey===undefined||m.key===scopedModelKey)
    .map((fitment) => ({
      ...fitment,
      machineProducts: [...fitment.machineProducts].sort((a, b) => a.name.localeCompare(b.name)),
      parts: [...fitment.parts].sort((a, b) => {
        const assembly = a.assembly.localeCompare(b.assembly);
        if (assembly) return assembly;
        return a.name.localeCompare(b.name);
      }),
    }))
    .sort((a, b) =>
      a.brand.localeCompare(b.brand) ||
      a.equipmentType.localeCompare(b.equipmentType) ||
      a.model.localeCompare(b.model) ||
      String(a.variant || "").localeCompare(String(b.variant || ""))
    );

  const brandMap = new Map<string, { types: Set<string>; models: Set<string>; parts: Set<string> }>();
  modelList.forEach((fitment) => {
    const entry = brandMap.get(fitment.brand) || {
      types: new Set<string>(),
      models: new Set<string>(),
      parts: new Set<string>(),
    };
    entry.types.add(fitment.equipmentType);
    entry.models.add(fitment.key);
    fitment.parts.forEach((part) => entry.parts.add(partIdentity(part)));
    brandMap.set(fitment.brand, entry);
  });

  const brands = Array.from(brandMap.entries())
    .map(([brand, value]) => ({
      brand,
      equipmentTypes: value.types.size,
      models: value.models.size,
      parts: value.parts.size,
    }))
    .sort((a, b) => a.brand.localeCompare(b.brand));

  return { brands, models: modelList };
}

export function getAssemblies(fitment: EquipmentModelFitment) {
  const counts = new Map<string, number>();
  fitment.parts.forEach((part) => counts.set(part.assembly, (counts.get(part.assembly) || 0) + 1));
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildPartTree(parts: FitmentPart[]): FitmentPartNode[] {
  const byPartNumber = new Map<string, FitmentPart>();
  parts.forEach((part) => {
    const key = normalize(part.partNumber);
    if (key && !byPartNumber.has(key)) byPartNumber.set(key, part);
  });

  const childIds = new Set<string>();
  const children = new Map<string, FitmentPart[]>();
  parts.forEach((part) => {
    const parentKey = normalize(part.parentPartNumber || "");
    const parent = parentKey ? byPartNumber.get(parentKey) : undefined;
    if (!parent || partIdentity(parent) === partIdentity(part)) return;
    const parentId = partIdentity(parent);
    childIds.add(partIdentity(part));
    const list = children.get(parentId) || [];
    list.push(part);
    children.set(parentId, list);
  });

  const buildNode = (part: FitmentPart, ancestry = new Set<string>()): FitmentPartNode => {
    const id = partIdentity(part);
    if (ancestry.has(id)) return { part, children: [] };
    const nextAncestry = new Set(ancestry);
    nextAncestry.add(id);
    return {
      part,
      children: (children.get(id) || [])
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((child) => buildNode(child, nextAncestry)),
    };
  };

  return parts
    .filter((part) => !childIds.has(partIdentity(part)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((part) => buildNode(part));
}

export function searchPartsFitment(index: PartsFitmentIndex, query: string, limit = 24): FitmentSearchHit[] {
  const term = normalize(query);
  if (!term) return [];

  const hits: Array<FitmentSearchHit & { score: number }> = [];
  index.models.forEach((fitment) => {
    const modelText = normalize(
      `${fitment.brand} ${fitment.equipmentType} ${fitment.model} ${fitment.variant || ""}`
    );
    if (modelText.includes(term)) {
      const exactModel = normalize(fitment.model) === term;
      hits.push({
        kind: "model",
        key: `model:${fitment.key}`,
        brand: fitment.brand,
        equipmentType: fitment.equipmentType,
        model: fitment.model,
        variant: fitment.variant,
        label: fitment.variant ? `${fitment.model} · ${fitment.variant}` : fitment.model,
        detail: `${fitment.brand} · ${fitment.equipmentType} · ${fitment.parts.length} mapped part${fitment.parts.length === 1 ? "" : "s"}`,
        score: exactModel ? 0 : 3,
      });
    }

    fitment.parts.forEach((part) => {
      const partNumber = normalize(part.partNumber);
      const sku = normalize(part.product?.sku || "");
      const partText = normalize(
        `${fitment.brand} ${fitment.equipmentType} ${fitment.model} ${fitment.variant || ""} ${part.assembly} ${part.name} ${part.partNumber} ${part.product?.sku || ""} ${part.reference || ""}`
      );
      if (!partText.includes(term)) return;
      const exactPart = partNumber === term || sku === term;
      hits.push({
        kind: "part",
        key: `part:${fitment.key}:${partIdentity(part)}`,
        brand: fitment.brand,
        equipmentType: fitment.equipmentType,
        model: fitment.model,
        variant: fitment.variant,
        assembly: part.assembly,
        part,
        label: part.name,
        detail: `${part.partNumber} · ${fitment.brand} ${fitment.model} · ${part.assembly}`,
        score: exactPart ? 0 : 2,
      });
    });
  });

  return hits
    .sort((a, b) => a.score - b.score || a.label.localeCompare(b.label))
    .slice(0, Math.max(1, limit))
    .map(({ score: _score, ...hit }) => hit);
}
