import type {PublicExport,ProjectionRow} from "./equipmentOnboardingCore.mjs";
export const publicProjectionKeys:readonly string[];
export function publishedOnline(row:unknown):row is ProjectionRow;
export function validatePublicEquipmentExport(value:unknown,scope?:{businessAccountId:string;providerId:string}):PublicExport;
