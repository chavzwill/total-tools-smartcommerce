import explodedChainsaw from "../assets/editorial/chainsaw-exploded-preview.webp";
import type { PreviewEquipmentVisual } from "../lib/equipmentVisual";

// These illustrative previews are isolated from connected-provider fitment and
// inventory. Only merchant-approved exact model assets are used in live commerce.
const editorials=import.meta.glob<string>("../assets/editorial/service-*.webp",{eager:true,query:"?url",import:"default"});
const asset=(name:string)=>editorials["../assets/editorial/service-"+name+".webp"];
const atlas=asset("atlas"),assembledAtlas=asset("atlas-complete");
const cell=(column:0|1,row:0|1)=>({atlas:atlas?{image:atlas,column,row}:undefined,assembledAtlas:assembledAtlas?{image:assembledAtlas,column,row}:undefined});
export const previewEquipmentVisuals: readonly PreviewEquipmentVisual[] = [
  {family:"Chainsaws",assembled:asset("chainsaw-complete"),exploded:explodedChainsaw},
  ...(atlas?[
    {family:"Generators",...cell(0,0)},
    {family:"Power Tools",...cell(1,0)},
    {family:"Pressure Washers",...cell(0,1)},
    {family:"Air Compressors",...cell(1,1)},
  ]:[]),
];
