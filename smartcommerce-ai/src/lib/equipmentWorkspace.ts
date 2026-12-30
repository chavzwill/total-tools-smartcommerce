import type { InventoryAvailability } from "../platform";
import type { Product, RentalItem } from "../types";
import type { EquipmentModelFitment } from "./partsFitment";

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const explicit = (specs: Record<string,string>, keys: string[]) =>
  Object.entries(specs || {}).find(([key,value])=>keys.includes(normalize(key))&&String(value).trim())?.[1]?.trim() || "";
export type EquipmentMode = "buy"|"rent"|"parts"|"repair";
export type EquipmentSelection = { family: string; productId?: string; modelKey?: string; rentalId?: string; assembly?:string };
export type EquipmentFamily = { name: string; products: Product[]; rentals: RentalItem[]; models: EquipmentModelFitment[]; image?: string };
export function getEquipmentFamily(product: Product) {
  return explicit(product.specs,["equipment type","machine type","equipment family","machine family"]) || product.category || "Products";
}
export function getRentalFamily(rental: RentalItem) {
  return explicit(rental.specs,["equipment type","machine type","equipment family","machine family"]) || rental.category || "Rental equipment";
}
export function buildEquipmentFamilies(products: Product[], rentals: RentalItem[], models: EquipmentModelFitment[]) {
  const families=new Map<string,EquipmentFamily>();
  const ensure=(name:string)=>{
    const key=normalize(name);
    if(!families.has(key))families.set(key,{name,products:[],rentals:[],models:[]});
    return families.get(key)!;
  };
  const partIds=new Set(models.flatMap(m=>m.parts.map(p=>p.product?.id).filter(Boolean)));
  const modeled=new Map(models.flatMap(m=>m.machineProducts.map(p=>[p.id,m.equipmentType] as const)));
  const rentedProductIds=new Set(rentals.map(r=>r.productId).filter(Boolean));
  products.filter(p=>!partIds.has(p.id)&&(modeled.has(p.id)||rentedProductIds.has(p.id)||isEquipmentProduct(p))).forEach(p=>{
    const family=ensure(modeled.get(p.id)||getEquipmentFamily(p));
    family.products.push(p); const image=p.equipmentImage===null?undefined:p.equipmentImage||p.image; if(image&&!family.image)family.image=image;
  });
  rentals.forEach(r=>{
    // A product-linked asset joins its declared product family, never by a fuzzy name.
    const product=products.find(p=>r.productId && p.id===r.productId);
    const family=ensure(product?modeled.get(product.id)||getEquipmentFamily(product):getRentalFamily(r));
    family.rentals.push(r); if(r.image&&!family.image)family.image=r.image;
  });
  models.forEach(m=>{
    const family=ensure(m.equipmentType); family.models.push(m);
    if(!family.image)family.image=m.machineProducts.map(p=>p.equipmentImage===null?undefined:p.equipmentImage||p.image).find(Boolean);
  });
  return [...families.values()].sort((a,b)=>a.name.localeCompare(b.name));
}
export function equipmentFamiliesMatching(families:EquipmentFamily[], query:string) {
  const terms=normalize(query).split(" ").filter(Boolean);
  return families.filter(f=>{
    const haystack=normalize([f.name,...f.products.map(p=>p.name+" "+p.sku),...f.rentals.map(r=>r.name),...f.models.map(m=>m.brand+" "+m.model+" "+(m.variant||""))].join(" "));
    return terms.every(t=>haystack.includes(t));
  });
}
export function equipmentHref(selection:EquipmentSelection, mode?:EquipmentMode) {
  const query=new URLSearchParams();
  if(selection.family)query.set("family",selection.family);
  if(selection.productId)query.set("product",selection.productId);
  if(selection.modelKey)query.set("model",selection.modelKey);
  if(selection.rentalId)query.set("asset",selection.rentalId);
  if(mode)query.set("mode",mode);
  if(selection.assembly&&selection.modelKey&&(mode==="parts"||mode==="repair"))query.set("assembly",selection.assembly);
  return "/equipment"+(query.size?"?"+query.toString():"");
}
export function exactModelForProduct(models:EquipmentModelFitment[], productId:string) {
  const matches=models.filter(m=>m.machineProducts.some(p=>p.id===productId));
  return matches.length===1?matches[0]:undefined;
}
export function exactRentalMatches(rentals:RentalItem[],productId:string|undefined) {
  return productId?rentals.filter(r=>r.productId===productId):[];
}
export function machineRepairHref(equipment:string,model:string,assembly:string,issue:string,branch:string,part?:string) {
  const query=new URLSearchParams({equipment:equipment.slice(0,200),model:model.slice(0,200),issue:[assembly&&"Customer-selected area: "+assembly,part&&"Referenced part: "+part,issue].filter(Boolean).join("\n").slice(0,700)});
  if(branch!=="Online")query.set("branch",branch);
  return "/repairs?"+query;
}
export function machineAssistantPrompt(machine:string,mode:EquipmentMode,assembly:string,question:string,partName?:string,partNumber?:string) {
  return `Selected equipment: ${machine}. Task: ${mode}. ${assembly?"Customer-selected assembly: "+assembly+". ":""}${partName&&partNumber?"Customer-selected component: "+partName+" (OEM "+partNumber+"). ":""}Customer question: ${question.trim()}. Preserve customer choice; distinguish verified catalogue facts from possibilities and do not infer fitment, stock or diagnosis.`;
}

export function isEquipmentProduct(product: Product) {
  const specs=product.specs||{};
  const part=Boolean(explicit(specs,["oem part number","manufacturer part number","part number","compatible models","compatible model","fits models","fits model"])) || /\b(parts?|spares?|replacement|component)\b/i.test(explicit(specs,["item type","product type","record type","catalog type"])+" "+product.category);
  return !part&&(Boolean(product.rentable)||product.repairable===true||Boolean(explicit(specs,["equipment type","machine type","equipment family","machine family","equipment model","machine model"])));
}

/** Discovery only, never a model/asset compatibility relationship. */
export function relatedRentalSearch(rentals:RentalItem[],family:string) {
  const words=normalize(family).split(/[^a-z0-9]+/).filter(w=>w.length>2&&!["equipment","tools","products","machine","machines","rental"].includes(w)).map(w=>w.replace(/s$/,""));
  if(!words.length)return [];
  return rentals.filter(r=>{const hay=normalize(r.name+" "+getRentalFamily(r)).split(/[^a-z0-9]+/).map(w=>w.replace(/s$/,""));return words.every(w=>hay.includes(w));});
}

/** Accept one non-preview record for the explicitly requested rental asset and branch.
 * The rental endpoint is asset-scoped, but its availability records identify
 * the product; require both product and branch when returned. */
export function rentalDateRecord(records:InventoryAvailability[],rental:RentalItem) {
  if(!rental.branchId)return;
  const identity=rental.productId||rental.id;
  const matches=records.filter(r=>String(r.productId)===identity&&String(r.branchId)===rental.branchId&&r.metadata?.liveVerified!==false&&r.metadata?.source!=="preview_catalogue"&&r.status!=="unknown");
  return matches.length===1?matches[0]:undefined;
}
