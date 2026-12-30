/**
 * Merchant/manufacturer-approved, model-specific visual asset manifest.
 * Add only assets with documented permission and reviewed exact variant/assembly
 * mappings. Never use a generic illustration to establish a physical location.
 */
export type EquipmentDiagram = {
  modelKey?: string;
  /** Exact provider product identifier, including service-only models without a parts graph. */
  productId?: string;
  image: string;
  /** Complete machine rendering of the same exact model/variant, when supplied. */
  assembledImage?: string;
  sourceTitle: string;
  sourceUrl: string;
  hotspots: readonly { assembly: string; x: number; y: number }[];
};
export const approvedEquipmentDiagrams: readonly EquipmentDiagram[] = [];
