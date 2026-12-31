import type { ReferenceFitmentModel } from "../data/partsReferenceCatalog";
import type { EquipmentDiagramEvidence } from "../platform/contracts";
export type ApprovedModelReference=ReferenceFitmentModel & {diagram?:EquipmentDiagramEvidence};
export function exactModelKey(brand:unknown,family:unknown,model:unknown,variant?:unknown):string|undefined;
export function validateModelReference(value:unknown,expectedKey?:string):ApprovedModelReference|undefined;

export type ModelReferenceSummary={modelKey:string;brand:string;equipmentType:string;model:string;variant?:string;componentCount:number;diagramAvailable:boolean;assembledImage?:string};
export function validateModelSummary(value:unknown):ModelReferenceSummary|undefined;
