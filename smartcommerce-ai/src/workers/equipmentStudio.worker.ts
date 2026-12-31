import {createEquipmentStudioEngine,type StudioScope} from "../lib/equipmentStudioEngine.mjs";
import type {EquipmentReview} from "../lib/equipmentOnboardingCore.mjs";

const engine=createEquipmentStudioEngine();
type Command={id:number;action:"load";file:File;scope?:StudioScope}|{id:number;action:"search";query:string}|{id:number;action:"inspect";productId:string}|{id:number;action:"audit";review:EquipmentReview}|{id:number;action:"review";file:File};
const channel=self as unknown as {onmessage:(event:MessageEvent<Command>)=>void;postMessage:(message:unknown)=>void};
let pending=Promise.resolve();
async function parse(file:File,limit:number){
  if(!(file instanceof File)||file.size<2||file.size>limit)throw Error("FILE_SIZE_LIMIT");
  try{return JSON.parse(await file.text());}catch{throw Error("INVALID_JSON_FILE");}
}
channel.onmessage=(event)=>{
  const command=event.data;
  // Serializes requests, guaranteeing a review is checked against one stable
  // catalogue instance even if import and audit commands arrive close together.
  pending=pending.then(async ()=>{
    try{
      let result:unknown;
      if(command.action==="load")result=engine.load(await parse(command.file,100*1024*1024),command.scope);
      else if(command.action==="search")result=engine.search(command.query);
      else if(command.action==="inspect")result=await engine.inspect(command.productId);
      else if(command.action==="audit")result=await engine.audit(command.review);
      else if(command.action==="review"){
        const review=await parse(command.file,30*1024*1024);
        const audit=await engine.audit(review);
        result={review,audit};
      }else throw Error("INVALID_STUDIO_ACTION");
      channel.postMessage({id:command.id,ok:true,result});
    }catch(error){
      const message=error instanceof Error?error.message:"STUDIO_OPERATION_FAILED";
      // Never return file contents, parsing stack traces or arbitrary exception details.
      channel.postMessage({id:command.id,ok:false,error:/^[A-Z][A-Z0-9_]{2,63}$/.test(message)?message:"STUDIO_OPERATION_FAILED"});
    }
  });
};
