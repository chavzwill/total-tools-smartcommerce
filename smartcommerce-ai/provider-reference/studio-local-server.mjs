// Explicitly local operator sandbox. Never configured with POS credentials.
// A fresh private directory is created per launch; no existing DB is opened.
import http from "node:http";
import {createReadStream,mkdtempSync,chmodSync,statSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve,join,extname,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {createCatalogueIndex} from "./catalogue-index.mjs";
import {prepareEquipmentPublication,publishEquipmentPublication} from "./equipment-onboarding.mjs";
import {validatePublicEquipmentExport} from "../src/lib/equipmentPublicProjection.mjs";

const MAX_BODY=132*1024*1024;
const types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json"};
const token=()=>randomBytes(32).toString("hex");
const same=(a,b)=>typeof a==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function json(res,status,payload){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(payload));}
async function readJson(req){
  const chunks=[];let size=0;
  if(Number(req.headers["content-length"])>MAX_BODY)throw Error("BODY_TOO_LARGE");
  for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY)throw Error("BODY_TOO_LARGE");chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export function createLocalStudioServer({assetsDirectory,port=0}={}){
  const root=resolve(assetsDirectory||fileURLToPath(new URL("../dist/equipment-studio/",import.meta.url)));
  const directory=mkdtempSync(join(tmpdir(),"smartcommerce-equipment-"));chmodSync(directory,0o700);
  const filename=join(directory,"staged-equipment.sqlite"),secret=token();
  let scope,latest,building=false,origin;
  const server=http.createServer(async(req,res)=>{
    res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: https:; connect-src 'self'; worker-src 'self' blob:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    if(req.headers.host!==origin?.slice("http://".length))return json(res,403,{error:"HOST_REJECTED"});
    let path;try{path=new URL(req.url,origin).pathname;}catch{return json(res,400,{error:"INVALID_REQUEST"});}
    if(path.startsWith("/__equipment/")){
      if(!same(req.headers.authorization,"Bearer "+secret))return json(res,403,{error:"LOCAL_OPERATOR_REQUIRED"});
      if(req.headers.origin&&req.headers.origin!==origin)return json(res,403,{error:"ORIGIN_REJECTED"});
      if(path==="/__equipment/publish"&&req.method==="POST"){
        if(req.headers.origin!==origin||req.headers["content-type"]!=="application/json")return json(res,403,{error:"ORIGIN_OR_TYPE_REJECTED"});
        if(building)return json(res,409,{error:"PUBLICATION_IN_PROGRESS"});
        building=true;
        try{
          const input=await readJson(req);
          if(!input||typeof input!=="object"||Array.isArray(input)||Object.keys(input).some(k=>!["catalogue","review","attested"].includes(k))||input.attested!==true||typeof input.review?.approvalRevision!=="string"||input.review.approvalRevision.trim()==="draft"||!/^[A-Za-z0-9._-]{1,100}$/.test(input.review.approvalRevision)||!input.review.models?.length)throw Error("REVIEW_REQUIRED");
          const catalogue=validatePublicEquipmentExport(input.catalogue,scope);
          const review=input.review;
          // Validate before opening or creating a database; all rules re-run
          // with server-side hashes, independent of the browser audit.
          if(!prepareEquipmentPublication(catalogue,review).ok)throw Error("REVIEW_CONFLICT");
          const nextScope={businessAccountId:catalogue.businessAccountId,providerId:catalogue.providerId};
          const db=createCatalogueIndex({...nextScope,filename});
          try{
            const revision="local-"+Date.now()+"-"+randomBytes(6).toString("hex");
            const result=publishEquipmentPublication(db,catalogue,review,revision);
            scope=nextScope;latest={publishedRevision:result.publishedRevision,publishedRows:result.publishedRows};
            return json(res,200,latest);
          }finally{db.close();}
        }catch(e){return json(res,e?.message==="BODY_TOO_LARGE"?413:422,{error:"LOCAL_STAGE_REJECTED"});}
        finally{building=false;}
      }
      if(path==="/__equipment/index"&&req.method==="GET"){
        if(building||!latest||!existsSync(filename))return json(res,409,{error:"INDEX_NOT_READY"});
        const size=statSync(filename).size;
        res.writeHead(200,{"Content-Type":"application/vnd.sqlite3","Content-Length":size,"Content-Disposition":'attachment; filename="smartcommerce-staging-index.sqlite"'});
        const stream=createReadStream(filename);stream.on("error",()=>res.destroy());stream.pipe(res);return;
      }
      return json(res,404,{error:"UNKNOWN_ACTION"});
    }
    if(req.method!=="GET"&&req.method!=="HEAD")return json(res,405,{error:"READ_ONLY_ASSET"});
    // Only built entry and generated hashed assets. No arbitrary disk paths.
    const relative=path==="/"?"index.html":/^\/assets\/[A-Za-z0-9._-]+$/.test(path)?join("assets",basename(path)):undefined;
    if(!relative)return json(res,404,{error:"NOT_FOUND"});
    const file=resolve(root,relative),type=types[extname(file)];
    if(!type||!existsSync(file)||!statSync(file).isFile())return json(res,404,{error:"NOT_FOUND"});
    res.writeHead(200,{"Content-Type":type,"Content-Length":statSync(file).size});if(req.method==="HEAD")return res.end();
    createReadStream(file).on("error",()=>res.destroy()).pipe(res);
  });
  server.requestTimeout=180000;server.headersTimeout=10000;
  return {filename,secret,server,async start(){await new Promise((ok,fail)=>{server.once("error",fail);server.listen(port,"127.0.0.1",ok);});origin="http://127.0.0.1:"+server.address().port;return {origin,url:origin+"/#session="+secret};},close:()=>new Promise(resolve=>server.close(resolve))};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const local=createLocalStudioServer({port:4178});
  try{
    const {url}=await local.start();
    console.log("SmartCommerce isolated equipment studio. Open this local URL in your browser:");console.log(url);
    console.log("Staging database will be written only to:",local.filename);console.log("Stop with Ctrl+C. The database remains available for authorized POS handoff.");
  }catch{console.error("Unable to start local studio (port 4178 may already be in use).");process.exitCode=1;}
}
