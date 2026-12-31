// The only inventory fields accepted by the visual onboarding studio.
export const publicProjectionKeys=Object.freeze(["id","sku","name","active","online_available","category_id","brand_name","model_number","manufacturer_part_number","description","image_path","price","tax_rate","is_rental","is_service","rentable","repairable","branch_id","branch_stock_qty","branch_min_stock","barcode","equipment_family","model_variant","compatible_models","assembly","parent_part_number","diagram_reference","equipment_kind"]);
const permitted=new Set(publicProjectionKeys);
const record=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const text=(v,max=200)=>typeof v==="string"&&v.length>0&&v.length<=max&&v.trim()===v&&!/[\u0000-\u001f\u007f]/.test(v);
export const publishedOnline=row=>record(row)&&[1,true].includes(row.active)&&[1,true].includes(row.online_available)&&!row.branch_id;
export function validatePublicEquipmentExport(input,scope){
  if(!record(input)||Object.keys(input).some(k=>!["businessAccountId","providerId","revision","rows"].includes(k))||!text(input.businessAccountId)||!text(input.providerId)||!text(input.revision,100)||!Array.isArray(input.rows)||input.rows.length>500000)throw Error("INVALID_PUBLIC_EXPORT");
  if(scope&&(input.businessAccountId!==scope.businessAccountId||input.providerId!==scope.providerId))throw Error("EXPORT_TENANT_MISMATCH");
  for(const r of input.rows){
    if(!record(r)||Object.keys(r).some(k=>!permitted.has(k)))throw Error("NON_PUBLIC_EXPORT_FIELD");
    if(!text(r.id)||!text(r.sku)||!text(r.name,500)||![1,0,true,false].includes(r.active)||![1,0,true,false].includes(r.online_available)||r.branch_id!==undefined&&!text(r.branch_id)||Object.values(r).some(v=>v!==null&&typeof v!=="string"&&typeof v!=="boolean"&&!(typeof v==="number"&&Number.isFinite(v))))throw Error("INVALID_PUBLIC_PRODUCT");
  }
  return input;
}
