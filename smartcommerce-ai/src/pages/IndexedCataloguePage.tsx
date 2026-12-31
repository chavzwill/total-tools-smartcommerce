import { useEffect,useRef,useState } from "react";
import { ChevronLeft,ChevronRight,Search,Sparkles } from "lucide-react";
import Container from "../components/shared/Container";
import ProductTile from "../components/demo/ProductTile";
import { loadIndexedBranchCatalogue,type IndexedBranchCatalogueRequest,type IndexedBranchCatalogueResult } from "../lib/branchCatalogue";
import { getShoppingBranch } from "../lib/shoppingBranch";
import { getRoute,go,routeHref } from "../lib/router";
import { useVoiceWorkspace } from "../components/voice/VoiceExperience";
import { describeVoiceChoices,matchVoiceChoice } from "../lib/voiceCommands";
import { slugify } from "../lib/format";
import { createApiClient } from "../apiClient";
import type { PlatformPage,ProductCategory } from "../platform";
import type { Product } from "../types";
type Actions={wishlist:string[];compared:string[];onWishlist:(id:string)=>void;onCompare:(id:string)=>void;onAdd:(id:string)=>void};
type Page=Extract<IndexedBranchCatalogueResult,{success:true}>["data"];
type Cursor={cursor?:string;snapshotRevision?:string};
const api=createApiClient();
const initialParams=()=>new URLSearchParams(window.location.hash.split("?")[1]||"");
const normalized=(v:string)=>v.trim().slice(0,300);
export default function IndexedCataloguePage({actions,title,initialQuery="",categorySlug}:{actions:Actions;title:string;initialQuery?:string;categorySlug?:string}){
  const branch=getShoppingBranch();
  const [draft,setDraft]=useState(()=>initialParams().get("q")??initialQuery);
  const [query,setQuery]=useState(()=>normalized(draft));
  const [brand,setBrand]=useState(()=>initialParams().get("brand")||"");
  const [categoryId,setCategoryId]=useState(()=>initialParams().get("categoryId")||"");
  const [rentable,setRentable]=useState(()=>initialParams().get("rentable")==="1");
  const [sort,setSort]=useState<"best"|"name">(()=>initialParams().get("sort")==="name"?"name":"best");
  const [categoryOptions,setCategoryOptions]=useState<ProductCategory[]>([]);
  const [categoriesLoaded,setCategoriesLoaded]=useState(false);
  const [history,setHistory]=useState<Cursor[]>([{}]);
  const [page,setPage]=useState<Page>();
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [retry,setRetry]=useState(0);
  const generation=useRef(0);
  const previousScope=useRef("");
  const visited=useRef(new Map<number,{revision:string;ids:Set<string>;total?:number}>());
  const scope=[branch,query,categorySlug||"",categoryId,brand,rentable,sort].join("\u001f");
  const pageRequest=history[history.length-1];
  const matchingCategory=categorySlug?categoryOptions.filter(c=>slugify(c.name)===categorySlug):[];
  const resolvedCategory=categorySlug?(matchingCategory.length===1?matchingCategory[0].id:undefined):categoryId||undefined;
  useEffect(()=>{
    let live=true;
    void api.get<PlatformPage<ProductCategory>>("/platform/categories").then(r=>{
      if(!live)return;setCategoryOptions(r.success?r.data.items.filter(c=>c.active!==false):[]);setCategoriesLoaded(true);
    }).catch(()=>{if(live)setCategoriesLoaded(true);});
    return()=>{live=false;};
  },[]);
  useEffect(()=>{
    if(previousScope.current!==scope){
      previousScope.current=scope;visited.current.clear();
      if(history.length!==1||pageRequest.cursor){setHistory([{}]);return;}
    }
    const current=++generation.current;
    setLoading(true);setError("");setPage(undefined);
    if(categorySlug&&!categoriesLoaded)return;
    if(categorySlug&&!resolvedCategory){setError("This category could not be verified against the provider.");setLoading(false);return;}
    const request:IndexedBranchCatalogueRequest={search:query||undefined,categoryId:resolvedCategory,brand:brand.trim()||undefined,rentable:rentable?true:undefined,sort,...pageRequest};
    void loadIndexedBranchCatalogue(branch,request).then(result=>{
      if(current!==generation.current)return;
      if(!result.success)setError(result.message);
      else if(result.data.nextCursor&&history.some(h=>h.cursor===result.data.nextCursor))setError("The provider repeated a continuation. Restart the search.");
      else {
        const currentPage=history.length;
        const data=result.data;
        if(currentPage===1&&visited.current.get(1)?.revision!==data.snapshotRevision)visited.current.clear();
        const ids=new Set(data.products.map(p=>p.id));
        const conflicting=[...visited.current.entries()].some(([number,evidence])=>evidence.revision!==data.snapshotRevision||evidence.total!==undefined&&data.total!==undefined&&evidence.total!==data.total||number!==currentPage&&[...ids].some(id=>evidence.ids.has(id)));
        if(conflicting)setError("The provider catalogue changed or repeated products. Restart discovery.");
        else {visited.current.set(currentPage,{revision:data.snapshotRevision,ids,total:data.total});setPage(data);}
      }
      setLoading(false);
    }).catch(()=>{if(current===generation.current){setError("Could not retrieve the selected catalogue page.");setLoading(false);}});
    return()=>{generation.current++;};
  },[scope,history,categoriesLoaded,resolvedCategory,retry]);
  useEffect(()=>{
    const raw=window.location.hash.slice(1).split("?")[0];
    const params=new URLSearchParams();
    if(query)params.set("q",query);if(brand)params.set("brand",brand);if(categoryId&&!categorySlug)params.set("categoryId",categoryId);if(rentable)params.set("rentable","1");if(sort!=="best")params.set("sort",sort);if(branch!=="Online")params.set("branch",branch);
    window.history.replaceState(null,"",window.location.pathname+window.location.search+"#"+raw+(params.size?"?"+params:""));
  },[scope]);
  const products=page?.products||[];
  const submit=(value:string)=>{visited.current.clear();setQuery(normalized(value));setDraft(value);setHistory([{}]);};
  const next=()=>{if(page?.nextCursor)setHistory(h=>[...h,{cursor:page.nextCursor,snapshotRevision:page.snapshotRevision}]);};
  const back=()=>setHistory(h=>h.length>1?h.slice(0,-1):h);
  useVoiceWorkspace({path:getRoute().path,key:[scope,history.length,loading,...products.map(p=>p.id)].join("|"),help:"Say search for a product, list results, or select a product by name or SKU.",prompt:q=>"Current indexed catalogue query: "+query+". "+q,
    handle:command=>{
      if(command.kind==="search"&&command.target==="products"){submit(command.query);return {text:"Searching the provider catalogue."};}
      if((command.kind==="list"||command.kind==="select")&&["product","model","result"].includes(command.target)){
        if(loading||error)return {text:"The current page is not available."};
        const choices=products.map(p=>({label:p.name,aliases:[p.sku],value:p}));
        if(command.kind==="list")return {text:describeVoiceChoices(choices,"products on this page")};
        const matches=matchVoiceChoice(command.query,choices).matches;
        if(matches.length!==1)return {text:"Please select an exact result on this page."};
        go("/product/"+encodeURIComponent((matches[0].value as Product).id));return {text:"Opening "+matches[0].label+"."};
      }
    }});
  return <div className="demo-page sc-product-discovery">
    <section className="demo-page-hero sc-product-discovery__hero"><Container><h1>{categorySlug?categoryOptions.find(c=>c.id===resolvedCategory)?.name||title:title}</h1><p>{branch==="Online"?"Online catalogue":branch+" catalogue"} · Search across the connected provider.</p></Container></section>
    <Container size="wide" className="sc-product-discovery__workspace">
      <div className="sc-product-discovery__search-row"><form onSubmit={e=>{e.preventDefault();submit(draft);}}><Search size={20}/><label className="tt-sr-only" htmlFor="indexed-query">Search products</label><input id="indexed-query" value={draft} maxLength={300} onChange={e=>setDraft(e.target.value)} placeholder="Product, model, SKU or specification"/><button>Search</button></form><a href={routeHref("/assistant?prompt="+encodeURIComponent(query||"Help me choose products"))}><Sparkles size={17}/> Ask AI</a></div>
      <div className="sc-product-discovery__toolbar" style={{flexWrap:"wrap",gap:12}}>
        {!categorySlug&&categoryOptions.length>0&&<label>Category<select value={categoryId} onChange={e=>{setCategoryId(e.target.value);setHistory([{}]);}}><option value="">All categories</option>{categoryOptions.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        <form onSubmit={e=>{e.preventDefault();const v=new FormData(e.currentTarget).get("brand");setBrand(String(v||"").trim().slice(0,200));setHistory([{}]);}}><label>Exact brand <input name="brand" key={brand} defaultValue={brand} maxLength={200} placeholder="Any"/></label><button type="submit">Apply</button></form>
        <label><input type="checkbox" checked={rentable} onChange={e=>{setRentable(e.target.checked);setHistory([{}]);}}/> Rental offered</label>
        <label>Sort<select value={sort} onChange={e=>{setSort(e.target.value as "best"|"name");setHistory([{}]);}}><option value="best">Best match</option><option value="name">Name A–Z</option></select></label>
      </div>
      {loading?<div className="demo-empty" role="status"><h2>Checking connected catalogue…</h2></div>:error?<div className="demo-empty" role="alert"><h2>Catalogue page unavailable</h2><p>{error}</p><button type="button" onClick={()=>{visited.current.clear();setHistory([{}]);setRetry(i=>i+1);}}>Restart search</button></div>:products.length?<><p role="status">{page?.total!==undefined?page.total.toLocaleString()+" matching products":products.length+" products on this page"} · Page {history.length}</p><div className="demo-product-grid">{products.map(p=><ProductTile key={p.id} product={p} wished={actions.wishlist.includes(p.id)} compared={actions.compared.includes(p.id)} onWishlist={actions.onWishlist} onCompare={actions.onCompare} onAdd={actions.onAdd}/>)}</div></>:<div className="demo-empty"><h2>No products returned for this search</h2><p>Try a different search or clear a filter.</p></div>}
      {!loading&&!error&&page&&<nav aria-label="Catalogue pages" className="sc-product-discovery__toolbar" style={{justifyContent:"center",marginTop:20}}><button type="button" disabled={history.length===1} onClick={back}><ChevronLeft size={18}/> Previous</button><span>Page {history.length}</span><button type="button" disabled={!page.nextCursor} onClick={next}>Next <ChevronRight size={18}/></button></nav>}
    </Container>
  </div>;
}
