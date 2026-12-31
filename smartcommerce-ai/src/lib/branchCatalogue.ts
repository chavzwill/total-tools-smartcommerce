import fallbackImage from "../assets/generator-optimized.jpg";
import { createApiClient } from "../apiClient";
import type {
  Branch,
  CommerceProduct,
  InventoryAvailability,
  PlatformPage,
  ProductCategory,
} from "../platform";
import type { Category, Product } from "../types";
import type { ShoppingBranch } from "./shoppingBranch";
import { toCatalogueProduct,toCatalogueCategory } from "./catalogueProductProjection";
import { collectCataloguePages } from "./cataloguePagination";
import { availabilityFromPosCatalogueSnapshot } from "./posBranchInventorySnapshot";

const api = createApiClient();
const INVENTORY_CONCURRENCY = 8;

export type BranchCatalogueSnapshot = {
  products: Product[];
  categories: Category[];
  branchId?: string;
  branchName?: string;
};

export type BranchCatalogueResult =
  | { success: true; data: BranchCatalogueSnapshot }
  | { success: false; message: string };

async function mapWithConcurrency<T, R>(items: T[], limit: number, mapper: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(1, limit), Math.max(1, items.length)) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

async function resolveProviderBranch(branch: ShoppingBranch) {
  if (branch === "Online") return { branchId: undefined, branchName: undefined };
  const result = await api.get<Branch[]>("/platform/branches");
  if (!result.success) return undefined;
  const matches = result.data.filter((item) => item.active && item.name.trim().toLowerCase() === branch.toLowerCase());
  const selected = matches.length===1?matches[0]:undefined;
  return selected ? { branchId: String(selected.id), branchName: selected.name } : undefined;
}

export async function loadBranchCatalogue(branch: ShoppingBranch): Promise<BranchCatalogueResult> {
  const resolved = await resolveProviderBranch(branch);
  if (branch !== "Online" && !resolved) {
    return { success: false, message: `${branch} could not be resolved against the connected provider branches.` };
  }

  const branchId = resolved?.branchId;
  const branchName = resolved?.branchName;
  const [productResult, categoryResult] = await Promise.all([
    collectCataloguePages<CommerceProduct>(page=>{
      const params=new URLSearchParams({page:String(page.page),pageSize:String(page.pageSize)});
      if(page.cursor)params.set("cursor",page.cursor);
      if(branchId)params.set("branchId",branchId);
      return api.get<PlatformPage<CommerceProduct>>("/platform/products?"+params);
    }),
    api.get<PlatformPage<ProductCategory>>("/platform/categories"),
  ]);

  if (!productResult.ok) {
    return { success: false, message:productResult.message };
  }

  const categoryItems = categoryResult.success ? categoryResult.data.items.filter(c=>c.active!==false) : [];
  const productItems=productResult.items.filter(p=>p.active===true);
  const categoryMap = new Map(categoryItems.map((category) => [String(category.id), category]));
  const inventory = branchId
    ? await mapWithConcurrency(productItems, INVENTORY_CONCURRENCY, async (product) => {
        // Current POS read-only projections include branch on-hand and minimum
        // quantities, so most items need no extra network request. Only
        // providers lacking explicit, matching branch evidence fall back.
        const snapshot = availabilityFromPosCatalogueSnapshot(product, branchId);
        if (snapshot) return snapshot;
        const result = await api.get<InventoryAvailability[]>(
          `/platform/inventory/availability?productId=${encodeURIComponent(String(product.id))}&branchId=${encodeURIComponent(branchId)}&quantity=1`,
        );
        if (!result.success) return undefined;
        return result.data.filter((item) => String(item.branchId || "") === branchId && String(item.productId)===String(product.id));
      })
    : productItems.map(() => undefined);

  return {
    success: true,
    data: {
      products: productItems.map((product, index) => toCatalogueProduct(product, categoryMap, inventory[index], branchId, branchName,fallbackImage)),
      categories: categoryItems.map(c=>toCatalogueCategory(c,fallbackImage)),
      branchId,
      branchName,
    },
  };
}
export type IndexedBranchCatalogueRequest={
  equipmentKind?:"machine"|"part"; search?:string; categoryId?:string; brand?:string; rentable?:true; sort:"best"|"name"; cursor?:string; snapshotRevision?:string;
};
export type IndexedBranchCatalogueResult=
  |{success:true;data:BranchCatalogueSnapshot&{providerCategories:ProductCategory[];snapshotRevision:string;nextCursor?:string;total?:number}}
  |{success:false;message:string};

/** Only fetch one provider-validated page. Do not scan or slice a legacy catalogue. */
export async function loadIndexedBranchCatalogue(branch:ShoppingBranch,query:IndexedBranchCatalogueRequest):Promise<IndexedBranchCatalogueResult>{
  const resolved=await resolveProviderBranch(branch);
  if(branch!=="Online"&&!resolved)return {success:false,message:"The selected branch could not be verified."};
  const branchId=resolved?.branchId,branchName=resolved?.branchName;
  const params=new URLSearchParams({discoveryMode:"indexed-v1",pageSize:"24",sort:query.sort});
  for(const [key,value] of Object.entries(query))if(value!==undefined)params.set(key,String(value));
  if(branchId)params.set("branchId",branchId);
  const [result,categoryResult]=await Promise.all([api.get<PlatformPage<CommerceProduct>>("/platform/products?"+params),api.get<PlatformPage<ProductCategory>>("/platform/categories")]);
  if(!result.success)return {success:false,message:result.error.message||"Indexed catalogue unavailable."};
  const page=result.data;
  if(!page||page.discoveryMode!=="indexed-v1"||typeof page.snapshotRevision!=="string"||!page.snapshotRevision||!Array.isArray(page.items)||page.items.length>24||typeof page.hasNextPage!=="boolean"||query.snapshotRevision&&page.snapshotRevision!==query.snapshotRevision||page.hasNextPage&&(!page.nextCursor||page.nextCursor===query.cursor)||!page.hasNextPage&&page.nextCursor||new Set(page.items.map(p=>p.id)).size!==page.items.length||page.items.some(p=>p.active!==true))return {success:false,message:"The provider did not verify this catalogue page. Restart discovery."};
  const providerCategories=categoryResult.success?categoryResult.data.items.filter(c=>c.active!==false):[];
  const categoryMap=new Map(providerCategories.map(c=>[String(c.id),c]));
  // Page size bounds the maximum concurrent branch-evidence work, including legacy providers
  // that don't attach stock to every returned product. We don't claim missing evidence is stock.
  const inventory=branchId?await mapWithConcurrency(page.items,INVENTORY_CONCURRENCY,async(product)=>{
    const snapshot=availabilityFromPosCatalogueSnapshot(product,branchId);
    if(snapshot)return snapshot;
    const stock=await api.get<InventoryAvailability[]>(`/platform/inventory/availability?productId=${encodeURIComponent(String(product.id))}&branchId=${encodeURIComponent(branchId)}&quantity=1`);
    return stock.success?stock.data.filter(item=>String(item.productId)===String(product.id)&&String(item.branchId)===branchId):undefined;
  }):page.items.map(()=>undefined);
  return {success:true,data:{products:page.items.map((p,i)=>toCatalogueProduct(p,categoryMap,inventory[i],branchId,branchName,fallbackImage)),categories:providerCategories.map(c=>toCatalogueCategory(c,fallbackImage)),providerCategories,snapshotRevision:page.snapshotRevision,nextCursor:page.hasNextPage?page.nextCursor:undefined,total:page.total,branchId,branchName}};
}

/** One complete, provider-certified model closure. Never derive compatibility from a discovery page. */
export async function loadEquipmentFitment(productId:string,modelKey:string){
  const params=new URLSearchParams({discoveryMode:"fitment-v1",...(productId?{fitmentProductId:productId}:{fitmentModelKey:modelKey})});
  const [r,c]=await Promise.all([api.get<PlatformPage<CommerceProduct>>("/platform/products?"+params),api.get<PlatformPage<ProductCategory>>("/platform/categories")]);
  if(!r.success)return {success:false as const,message:r.error.message};
  const page=r.data;
  if(page.discoveryMode!=="fitment-v1"||!page.snapshotRevision||page.hasNextPage!==false||!Array.isArray(page.items)||page.items.length>512||modelKey&&modelKey!==page.fitmentModelKey||productId&&!page.items.some(p=>p.id===productId&&p.metadata?.equipmentKind==="machine"))return {success:false as const,message:"The exact equipment relationship could not be verified."};
  const categories=new Map((c.success?c.data.items:[]).map(v=>[String(v.id),v]));
  return {success:true as const,data:{products:page.items.map(p=>toCatalogueProduct(p,categories,undefined,undefined,undefined,fallbackImage)),modelKey:page.fitmentModelKey??null,reference:page.fitmentReference}};
}

/** Browse approved technical models, including repair/parts-only models with no sellable machine SKU. */
export async function loadIndexedReferenceModels(query:{search?:string;cursor?:string;snapshotRevision?:string}){
  const params=new URLSearchParams({discoveryMode:"model-reference-v1",pageSize:"24"});
  for(const [k,v] of Object.entries(query))if(v!==undefined)params.set(k,v);
  const r=await api.get<PlatformPage<CommerceProduct>>("/platform/products?"+params);
  if(!r.success)return {success:false as const,message:r.error.message};
  const d=r.data;
  if(d.discoveryMode!=="model-reference-v1"||!Array.isArray(d.fitmentModels)||d.fitmentModels.length>24||d.items.length!==0||!d.snapshotRevision||query.snapshotRevision&&d.snapshotRevision!==query.snapshotRevision||d.hasNextPage&&!d.nextCursor)return {success:false as const,message:"The technical model directory could not be verified."};
  return {success:true as const,data:{models:d.fitmentModels,snapshotRevision:d.snapshotRevision,nextCursor:d.hasNextPage?d.nextCursor:undefined}};
}
