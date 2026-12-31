import type { PlatformApiResult, PlatformPage } from "../platform/contracts";
export type CataloguePageRequest={page:number;pageSize:number;cursor?:string};
export type CatalogueCollection<T>={ok:true;items:T[]}|{ok:false;message:string};
const fail=(message:string)=>({ok:false as const,message});
/** A bounded, complete catalogue snapshot. Missing pages, repeated identity,
 * inconsistent counts, cursor loops and size ceilings are not silently passed
 * off as a complete catalogue. Enterprise discovery needs indexed search. */
export async function collectCataloguePages<T extends {id:string}>(fetchPage:(query:CataloguePageRequest)=>Promise<PlatformApiResult<PlatformPage<T>>>,options:{pageSize?:number;maxPages?:number;maxItems?:number}={}):Promise<CatalogueCollection<T>>{
  const pageSize=options.pageSize??200,maxPages=options.maxPages??100,maxItems=options.maxItems??10000;
  const items:T[]=[];const seen=new Set<string>();const cursors=new Set<string>();
  let cursor:string|undefined,expectedTotal:number|undefined;
  for(let page=1;page<=maxPages;page++){
    let result:PlatformApiResult<PlatformPage<T>>;
    try{result=await fetchPage({page,pageSize,cursor});}catch{return fail("The provider catalogue could not be retrieved.");}
    if(!result.success)return fail("The provider catalogue could not be retrieved.");
    const data=result.data;
    if(!data||!Array.isArray(data.items)||typeof data.hasNextPage!=="boolean")return fail("The provider returned an invalid catalogue page.");
    if(data.total!==undefined){
      if(!Number.isInteger(data.total)||data.total<0)return fail("The provider returned an invalid catalogue count.");
      if(expectedTotal!==undefined&&expectedTotal!==data.total)return fail("The catalogue changed during retrieval. Refresh and try again.");
      expectedTotal=data.total;
      if(expectedTotal>maxItems)return fail("The catalogue exceeds the current discovery snapshot limit.");
    }
    if(data.page!==undefined&&(!Number.isInteger(data.page)||data.page!==page))return fail("The provider returned an unexpected catalogue page.");
    for(const item of data.items){
      const id=String(item?.id??"");
      if(!id||seen.has(id))return fail("The provider returned duplicate or missing catalogue identities.");
      seen.add(id);items.push(item);
      if(items.length>maxItems)return fail("The catalogue exceeds the current discovery snapshot limit.");
    }
    if(!data.hasNextPage){
      if(expectedTotal!==undefined&&expectedTotal!==items.length)return fail("The provider catalogue is incomplete. Refresh and try again.");
      return {ok:true,items};
    }
    if(!data.items.length||expectedTotal!==undefined&&items.length>=expectedTotal)return fail("The provider returned inconsistent catalogue pagination.");
    const next=data.nextCursor;
    if(next!==undefined){
      if(typeof next!=="string"||!next.trim()||next.length>2000||cursors.has(next))return fail("The provider returned a repeated or invalid catalogue cursor.");
      cursors.add(next);cursor=next;
    }else if(cursor)return fail("The provider did not return a continuation cursor.");
  }
  return fail("The catalogue exceeds the current discovery page limit.");
}
