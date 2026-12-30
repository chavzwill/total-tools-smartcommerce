import { branchAwareHref, type ShoppingBranch } from "./shoppingBranch";
export type CustomerTask="shop"|"rent"|"repair"|"parts"|"business"|"project";
export type EntryFields={query?:string; start?:string; end?:string; fulfillment?:string; equipment?:string; model?:string; issue?:string; details?:string; task?:string};
const text=(value:string|undefined,max:number)=>typeof value==="string"?value.trim().slice(0,max):"";
export function validEntryDate(value:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T00:00:00Z");
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function entryError(task:CustomerTask,fields:EntryFields):string {
  if(task!=="rent")return "";
  const {start="",end=""}=fields;
  if(start&&!validEntryDate(start)||end&&!validEntryDate(end))return "Choose valid rental dates.";
  if(start&&end&&start>end)return "Return date must be on or after pickup date.";
  return "";
}
export function serviceEntryHref(task:CustomerTask,fields:EntryFields,branch:ShoppingBranch):string|undefined {
  if(entryError(task,fields))return;
  const params=new URLSearchParams();
  function add(key:string,value:string|undefined,max:number) {const v=text(value,max);if(v)params.set(key,v);}
  function route(path:string,scoped=false) {const query=params.toString();const href=path+(query?"?"+query:"");return scoped?branchAwareHref(href,branch):href;}
  switch(task) {
    case "shop":add("q",fields.query,500);return route(params.has("q")?"/search":"/products",true);
    case "rent":add("q",fields.query,200);add("start",fields.start,10);add("end",fields.end,10);
      if(fields.fulfillment==="pickup"||fields.fulfillment==="delivery")params.set("fulfillment",fields.fulfillment);
      return route("/rentals",true);
    case "repair":add("equipment",fields.equipment,200);add("model",fields.model,200);add("issue",fields.issue,700);
      if(branch!=="Online")params.set("branch",branch);
      return route("/repairs");
    case "parts":add("q",fields.query,300);return route("/parts",true);
    case "business":params.set("mode","quote");add("details",fields.details,700);return route("/commercial");
    case "project":add("prompt",fields.task,1200);return route("/assistant");
  }
}
