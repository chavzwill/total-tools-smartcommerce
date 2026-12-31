import type {EquipmentReview,OnboardingReport,ProjectionRow} from "./equipmentOnboardingCore.mjs";
export type StudioScope={businessAccountId:string;providerId:string};
export type StudioCatalogueSummary=StudioScope&{revision:string;publishedOnline:number;projectionRows:number;duplicateIdCount:number};
export type StudioProduct={productId:string;sku:string;name:string;brand:string;family:string;model:string;variant:string;oem:string;kind:string;service:boolean};
export type StudioIdentity=StudioProduct&{expectedIdentity:string;identity:Record<string,unknown>};
export function browserFingerprint(row:ProjectionRow):Promise<string>;
export function createEquipmentStudioEngine(options?:{fingerprint?:(row:ProjectionRow)=>Promise<string>}):{
  load(input:unknown,scope?:StudioScope):StudioCatalogueSummary;
  search(query:string):StudioProduct[];
  inspect(id:string):Promise<StudioIdentity>;
  audit(review:EquipmentReview):Promise<{ok:boolean;report:OnboardingReport}>;
};
