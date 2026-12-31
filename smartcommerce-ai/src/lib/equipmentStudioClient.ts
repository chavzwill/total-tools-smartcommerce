/** Per-mounted-session worker. All files and reconciliation results remain local. */
export function createEquipmentStudioClient(){
  const worker=new Worker(new URL("../workers/equipmentStudio.worker.ts",import.meta.url),{type:"module"});
  let sequence=0,closed=false;
  const pending=new Map<number,{resolve:(result:any)=>void;reject:(error:Error)=>void}>();
  const rejectAll=(code:string)=>{for(const request of pending.values())request.reject(new Error(code));pending.clear();};
  worker.onmessage=event=>{
    const response=event.data,request=pending.get(response?.id);
    if(!request)return;
    pending.delete(response.id);
    if(response.ok===true)request.resolve(response.result);else request.reject(new Error(response.error||"STUDIO_OPERATION_FAILED"));
  };
  worker.onerror=()=>rejectAll("STUDIO_WORKER_UNAVAILABLE");
  return {
    call<T>(action:string,args:Record<string,unknown>={}):Promise<T>{
      if(closed)return Promise.reject(new Error("STUDIO_SESSION_CLOSED"));
      const id=++sequence;
      return new Promise<T>((resolve,reject)=>{pending.set(id,{resolve,reject});try{worker.postMessage({id,action,...args});}catch{pending.delete(id);reject(new Error("STUDIO_OPERATION_FAILED"));}});
    },
    close(){closed=true;worker.terminate();rejectAll("STUDIO_SESSION_CLOSED");},
  };
}
