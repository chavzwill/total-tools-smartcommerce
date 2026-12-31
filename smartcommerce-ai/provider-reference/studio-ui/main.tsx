import {createRoot} from "react-dom/client";
import EquipmentIntelligenceStudio,{type LocalStageActions,type LocalStageResult} from "../../src/components/operations/equipment/EquipmentIntelligenceStudio";
import "../../src/styles/equipment-intelligence-studio.css";
import "./local.css";
const launch=new URLSearchParams(location.hash.slice(1)).get("session");
history.replaceState(null,"",location.pathname);
const auth=location.hostname==="127.0.0.1"&&launch&&/^[a-f0-9]{64}$/.test(launch)?launch:undefined;
function download(blob:Blob){
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="smartcommerce-staging-index.sqlite";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const actions:LocalStageActions|undefined=auth?{
  async publish(file,review){
    // Blob composition avoids reading the large catalogue as a second string
    // on the UI thread. Its bytes stay on the local loopback connection.
    const body=new Blob(['{"catalogue":',file,',"review":',JSON.stringify(review),',"attested":true}'],{type:"application/json"});
    const r=await fetch("/__equipment/publish",{method:"POST",credentials:"omit",cache:"no-store",redirect:"error",headers:{Authorization:"Bearer "+auth,"Content-Type":"application/json"},body});
    if(!r.ok)throw Error("LOCAL_STAGE_FAILED");
    const result=await r.json() as LocalStageResult;
    if(typeof result.publishedRevision!=="string"||!Number.isInteger(result.publishedRows))throw Error("LOCAL_STAGE_FAILED");
    return result;
  },
  async download(){
    const r=await fetch("/__equipment/index",{method:"GET",credentials:"omit",cache:"no-store",redirect:"error",headers:{Authorization:"Bearer "+auth}});
    if(!r.ok)throw Error("LOCAL_STAGE_FAILED");download(await r.blob());
  }
}:undefined;
createRoot(document.getElementById("root")!).render(<main className="studio-local-shell"><header className="studio-local-header"><div className="studio-local-mark">SC</div><div><div className="studio-local-name">SmartCommerce</div><h1>Equipment intelligence</h1></div><span className="studio-local-status">{actions?"Isolated local staging":"Local review only"}</span></header><EquipmentIntelligenceStudio localStage={actions}/></main>);
