import type {ApprovedModelReference} from "./modelReference.mjs";
export type ProjectionRow={
  id:string;sku:string;name:string;active:boolean|number;online_available:boolean|number;branch_id?:string;
  brand_name?:string;equipment_family?:string;equipment_kind?:"machine"|"part";model_number?:string;model_variant?:string;manufacturer_part_number?:string;compatible_models?:string;assembly?:string;parent_part_number?:string;diagram_reference?:string;is_service?:boolean|number;
  [key:string]:unknown;
};
export type PublicExport={businessAccountId:string;providerId:string;revision:string;rows:ProjectionRow[]};
export type ReviewLink={productId:string;sku:string;expectedIdentity:string;kind:"machine"|"part";modelKeys:string[];oemPartNumber?:string;assembly?:string};
export type EquipmentReview={schemaVersion:1;businessAccountId:string;providerId:string;approvalRevision:string;models:ApprovedModelReference[];links:ReviewLink[]};
export type OnboardingCandidate={productId:string;sku:string;expectedIdentity:string;possibleModelKeys:string[];requiresReview:true};
export type OnboardingReport={catalogueRevision:string;approvalRevision:string;counts:Record<string,number>;blockedProductCount:number;issues:{code:string;productId:string}[];candidates:OnboardingCandidate[];candidatesTruncated:boolean};
export type OnboardingResult={ok:boolean;rows:ProjectionRow[];references:ApprovedModelReference[];report:OnboardingReport};
export const identityFields:readonly string[];
export function equipmentIdentityInput(row:ProjectionRow):string;
export function reconcileEquipmentPublication(catalogue:PublicExport,review:EquipmentReview,options:{candidateLimit?:number;fingerprint:(row:ProjectionRow)=>string}):OnboardingResult;
