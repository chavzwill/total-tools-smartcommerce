import { useEffect,useState } from "react";
import { createApiClient } from "../apiClient";
import { indexedCatalogueEnabled } from "../data/providerMode";
import { getProducts } from "../data/products";
import fallbackImage from "../assets/generator-optimized.jpg";
import type { CommerceProduct,PlatformPage,ProductCategory } from "../platform";
import type { Product } from "../types";
import { toCatalogueProduct } from "./catalogueProductProjection";
const api=createApiClient();
type Snapshot={key:string;products:Product[];unresolved:string[];loading:boolean};
const readLegacy=(ids:string[])=>getProducts().filter(p=>ids.includes(p.id));
/** Exact published IDs are retrieved independently of the first catalogue page.
 * Bounded fan-out; unknown identities remain visible to the owning UI, never guessed. */
export function useResolvedCatalogueProducts(ids:string[]){
  const key=JSON.stringify([...new Set(ids)]);
  const indexed=indexedCatalogueEnabled();
  const [snapshot,setSnapshot]=useState<Snapshot>({key:"",products:[],unresolved:[],loading:true});
  useEffect(()=>{
    const requested=JSON.parse(key) as string[];
    let active=true;
    if(!indexed){
      const sync=()=>{const products=readLegacy(requested);setSnapshot({key,products,unresolved:requested.filter(id=>!products.some(p=>p.id===id)),loading:false});};
      sync();window.addEventListener("smartcommerce:products-changed",sync);
      return()=>window.removeEventListener("smartcommerce:products-changed",sync);
    }
    setSnapshot({key,products:[],unresolved:[],loading:true});
    if(!requested.length){setSnapshot({key,products:[],unresolved:[],loading:false});return;}
    void (async()=>{
      const categories=await api.get<PlatformPage<ProductCategory>>("/platform/categories");
      const map=new Map(categories.success?categories.data.items.filter(c=>c.active!==false).map(c=>[String(c.id),c]):[]);
      const bounded=requested.slice(0,100);
      const products:(Product|undefined)[]=new Array(bounded.length);
      let i=0;
      await Promise.all(Array.from({length:Math.min(6,bounded.length)},async()=>{
        while(active&&i<bounded.length){
          const index=i++,id=bounded[index];
          if(typeof id!=="string"||!id.trim()||id.length>200)continue;
          const result=await api.get<CommerceProduct>("/platform/products/"+encodeURIComponent(id));
          if(result.success&&String(result.data.id)===id&&result.data.active===true)products[index]=toCatalogueProduct(result.data,map,undefined,undefined,undefined,fallbackImage);
        }
      }));
      if(!active)return;
      const verified=products.filter((p):p is Product=>!!p);
      const found=new Set(verified.map(p=>p.id));
      setSnapshot({key,products:verified,unresolved:requested.filter(id=>!found.has(id)),loading:false});
    })().catch(()=>{if(active)setSnapshot({key,products:[],unresolved:requested,loading:false});});
    return()=>{active=false;};
  },[key,indexed]);
  return snapshot.key===key?snapshot:{key,products:indexed?[]:readLegacy(ids),unresolved:[],loading:indexed};
}
