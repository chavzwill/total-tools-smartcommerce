import type { EquipmentMode } from "./equipmentWorkspace";
import type { EquipmentDiagram } from "../data/equipmentDiagrams";

export type PreviewEquipmentVisual = {
  family: string;
  assembled?: string;
  assembledAtlas?: { image:string; column:0|1; row:0|1 };
  exploded?: string;
  /** A cell of a preview-only illustrative atlas. Never an OEM reference. */
  atlas?: { image:string; column:0|1; row:0|1 };
};
export type EquipmentVisualSelection = {
  family:string; modelKey?:string; productId?:string; photo?:string; representativePhoto?:boolean; preview:boolean;
  assemblyCount:number; mode:EquipmentMode;
};

/** One exact identity must match; ambiguous assets are never selected. */
export function resolveEquipmentVisual(selection:EquipmentVisualSelection, approved:readonly EquipmentDiagram[], previews:readonly PreviewEquipmentVisual[]) {
  const matches=approved.filter(d=>{
    if(selection.modelKey&&d.modelKey&&d.modelKey!==selection.modelKey)return false;
    if(selection.productId&&d.productId&&d.productId!==selection.productId)return false;
    return Boolean((selection.modelKey&&d.modelKey===selection.modelKey)||(selection.productId&&d.productId===selection.productId));
  });
  const verified=matches.length===1?matches[0]:undefined;
  const representative=selection.preview&&(!selection.productId||selection.representativePhoto||!selection.photo)?previews.find(p=>p.family.toLowerCase()===selection.family.toLowerCase()):undefined;
  const usePair=Boolean(representative&&(selection.representativePhoto||!selection.photo)&&(representative.assembled||representative.assembledAtlas));
  const composed=verified?.assembledImage||(usePair?representative?.assembled:selection.photo)||(!selection.photo?representative?.assembled:undefined);
  const assembledAtlas=!verified?.assembledImage&&!composed&&usePair?representative?.assembledAtlas:undefined;
  const exploded=verified?.image||representative?.exploded;
  const atlas=verified||exploded?undefined:representative?.atlas;
  const service=selection.mode==="parts"||selection.mode==="repair";
  const view=service?(exploded||atlas?"exploded":selection.assemblyCount>0?"assemblies":"unavailable"):"assembled";
  return {service,view,assembled:composed,assembledAtlas,exploded,atlas,verified,illustrative:Boolean(!verified&&(exploded||atlas)),representative:!verified?.assembledImage&&(Boolean(usePair)||Boolean(selection.representativePhoto&&selection.photo))};
}
