import {useEffect,useMemo,useRef,useState} from "react";
import {AlertCircle,ArrowRight,CheckCircle2,Download,FileUp,Layers,Link2,PackageSearch,Plus,Search,ShieldCheck,Trash2} from "lucide-react";
import EquipmentModelEditor from "./EquipmentModelEditor";
import {createEquipmentStudioClient} from "../../../lib/equipmentStudioClient";
import {exactModelKey,validateModelReference,type ApprovedModelReference} from "../../../lib/modelReference.mjs";
import type {EquipmentReview,OnboardingReport,ReviewLink} from "../../../lib/equipmentOnboardingCore.mjs";
import type {StudioCatalogueSummary,StudioIdentity,StudioProduct,StudioScope} from "../../../lib/equipmentStudioEngine.mjs";
import "../../../styles/equipment-intelligence-studio.css";

type Stage="inventory"|"models"|"mapping"|"review";
type Audit={ok:boolean;report:OnboardingReport;basis:EquipmentReview};
const steps=[{id:"inventory",label:"Inventory",icon:FileUp},{id:"models",label:"Technical models",icon:Layers},{id:"mapping",label:"SKU matching",icon:Link2},{id:"review",label:"Validate & hand off",icon:ShieldCheck}] as const;
const norm=(value:string|undefined)=>(value||"").trim().toLowerCase().replace(/\s+/g," ");
const keyFor=(m:ApprovedModelReference)=>exactModelKey(m.brand,m.equipmentType,m.model,m.variant)||"";
const modelLabel=(m:ApprovedModelReference)=>[m.brand,m.model,m.variant].filter(Boolean).join(" · ");
const blankModel=():ApprovedModelReference=>({brand:"",equipmentType:"",model:"",source:{title:"",url:"",sourceType:"manufacturer",checkedAt:""},parts:[]});
const reviewFor=(s:StudioCatalogueSummary):EquipmentReview=>({schemaVersion:1,businessAccountId:s.businessAccountId,providerId:s.providerId,approvalRevision:"draft",models:[],links:[]});
const message=(error:unknown)=>{
  const code=error instanceof Error?error.message:"STUDIO_OPERATION_FAILED";
  return ({INVALID_PUBLIC_EXPORT:"Import a published catalogue JSON export with retailer and provider IDs, revision and rows (maximum 500,000 rows).",NON_PUBLIC_EXPORT_FIELD:"The export contains a non-public field. Ask the POS for its public commerce projection; private fields are not accepted.",INVALID_PUBLIC_PRODUCT:"A product row is malformed. Check IDs, SKUs, names, publication flags and branch identity.",EXPORT_TENANT_MISMATCH:"This export belongs to a different retailer or provider.",INVALID_JSON_FILE:"The selected file is not valid JSON.",FILE_SIZE_LIMIT:"The file exceeds the local studio limit or is empty.",INVALID_REVIEW_SCOPE:"Review scope or schema does not match the current inventory export.",INVALID_MODEL_REFERENCE:"A model has invalid source, component, variant or diagram evidence.",DUPLICATE_MODEL_REFERENCE:"The review contains duplicate exact model identities.",INVALID_LINK:"A SKU mapping is malformed.",DUPLICATE_REVIEW_LINK:"One product has multiple mapping records.",UNKNOWN_MODEL_REFERENCE:"A mapping refers to a model that is absent from the review.",MIXED_RELATIONSHIP_SCOPE:"Part mappings must share exact brand, equipment family and variant in this provider version.",UNVERIFIED_PART_RELATIONSHIP:"The OEM and assembly are not listed in every selected technical model.",ASSEMBLY_LABEL_CONFLICT:"Assembly names must agree across the chosen models.",MODEL_LIST_DELIMITER_UNSUPPORTED:"A mapped model contains an unsupported list delimiter.",EXACT_PUBLISHED_PRODUCT_NOT_FOUND:"The exact published product is missing or ambiguous. Review the export.",SECURE_CONTEXT_REQUIRED:"This browser requires HTTPS or a localhost connection for identity verification.",STUDIO_WORKER_UNAVAILABLE:"The local validation worker stopped. Reopen the studio and import again.",LOCAL_STAGE_FAILED:"The isolated staging server rejected the publication or stopped. Verify the local review and server; no live POS was modified.",IMPORT_CATALOGUE_FIRST:"Import the public catalogue before reviewing mappings."} as Record<string,string>)[code]||"The local operation could not be completed. Check the input and try again.";
};
function downloadReview(review:EquipmentReview,ready:boolean){
  const blob=new Blob([JSON.stringify(review,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download=ready?"equipment-reviewed-publication.json":"equipment-review-draft.json";
  document.body.appendChild(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export type LocalStageResult={publishedRevision:string;publishedRows:number};
export type LocalStageActions={publish:(file:File,review:EquipmentReview)=>Promise<LocalStageResult>;download:()=>Promise<void>};
type Props={scope?:StudioScope;localStage?:LocalStageActions;onUnsavedChange?:(value:boolean)=>void};
/** Local preparation only. No staff/session mutation or POS publication authority. */
export default function EquipmentIntelligenceStudio({scope,localStage,onUnsavedChange}:Props){
  const [stage,setStage]=useState<Stage>("inventory");
  const [catalogue,setCatalogue]=useState<StudioCatalogueSummary>();
  const [review,setReview]=useState<EquipmentReview>();
  const [savedBasis,setSavedBasis]=useState<EquipmentReview>();
  const [audit,setAudit]=useState<Audit>();
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [note,setNote]=useState("");
  const [attested,setAttested]=useState(false);
  const [localResult,setLocalResult]=useState<LocalStageResult>();
  const currentFile=useRef<File|undefined>(undefined);
  const [modelFilter,setModelFilter]=useState("");
  const [modelPage,setModelPage]=useState(0);
  const [draft,setDraft]=useState<ApprovedModelReference>();
  const [originalKey,setOriginalKey]=useState("");
  const [dirty,setDirty]=useState(false);
  const [editorKey,setEditorKey]=useState(0);
  const [query,setQuery]=useState("");
  const [results,setResults]=useState<StudioProduct[]>([]);
  const [searched,setSearched]=useState("");
  const [identity,setIdentity]=useState<StudioIdentity>();
  const [kind,setKind]=useState<"machine"|"part">("machine");
  const [target,setTarget]=useState("");
  const [partIndex,setPartIndex]=useState("");
  const [extra,setExtra]=useState<string[]>([]);
  const [addTarget,setAddTarget]=useState("");
  const [linkVerified,setLinkVerified]=useState(false);
  const [linkFilter,setLinkFilter]=useState("");
  const [linkPage,setLinkPage]=useState(0);
  const client=useRef<ReturnType<typeof createEquipmentStudioClient>|undefined>(undefined);
  const alive=useRef(false),inFlight=useRef(false);
  useEffect(()=>{
    alive.current=true;client.current=createEquipmentStudioClient();
    return()=>{alive.current=false;client.current?.close();client.current=undefined;};
  },[]);
  const unsaved=dirty||Boolean(review&&review!==savedBasis&&(savedBasis||review.models.length||review.links.length));
  useEffect(()=>{
    onUnsavedChange?.(unsaved);
    const beforeUnload=(event:BeforeUnloadEvent)=>{if(unsaved){event.preventDefault();event.returnValue="";}};
    if(unsaved)window.addEventListener("beforeunload",beforeUnload);
    return()=>{window.removeEventListener("beforeunload",beforeUnload);onUnsavedChange?.(false);};
  },[unsaved,onUnsavedChange]);
  function saveReviewFile(value:EquipmentReview,approved:boolean){downloadReview(value,approved);setSavedBasis(value);}
  async function perform<T>(label:string,action:string,args:Record<string,unknown>,accept:(result:T)=>void){
    if(!client.current||inFlight.current)return;
    inFlight.current=true;setBusy(label);setError("");setNote("");
    try{const result=await client.current.call<T>(action,args);if(alive.current)accept(result);}
    catch(e){if(alive.current)setError(message(e));}
    finally{inFlight.current=false;if(alive.current)setBusy("");}
  }
  function changeReview(next:EquipmentReview){
    setReview(next);setAudit(undefined);setAttested(false);setLocalResult(undefined);setNote("");
  }
  function clearMapping(){setIdentity(undefined);setResults([]);setSearched("");setQuery("");setKind("machine");setTarget("");setPartIndex("");setExtra([]);setAddTarget("");setLinkVerified(false);}
  function importCatalogue(file?:File){
    if(!file||dirty)return;
    if(unsaved&&!window.confirm("Save your draft first if you need to keep it. Continue replacing the attached inventory?"))return;
    void perform<StudioCatalogueSummary>("Reading inventory export…","load",{file,scope},summary=>{
      currentFile.current=file;setCatalogue(summary);
      if(review&&review.businessAccountId===summary.businessAccountId&&review.providerId===summary.providerId)changeReview(review);
      else{setSavedBasis(undefined);changeReview(reviewFor(summary));setDraft(undefined);setOriginalKey("");setDirty(false);}
      clearMapping();setStage("inventory");setNote("Inventory imported locally. Review the model mappings before publication.");
    });
  }
  function importReview(file?:File){
    if(!file||!catalogue||dirty)return;
    if(unsaved&&!window.confirm("Replace the unsaved review with this file?"))return;
    void perform<{review:EquipmentReview;audit:{ok:boolean;report:OnboardingReport}}>("Validating review file…","review",{file},result=>{
      setLocalResult(undefined);setReview(result.review);setSavedBasis(result.review);setAudit({...result.audit,basis:result.review});setAttested(false);setDraft(undefined);setOriginalKey("");setDirty(false);clearMapping();setStage("review");
      setNote("Review file loaded. Any stale SKU or branch identity must be resolved.");
    });
  }
  const models=review?.models||[];
  const modelsByKey=useMemo(()=>new Map(models.map(m=>[keyFor(m),m])),[review?.models]);
  const visibleModels=useMemo(()=>models.filter(m=>norm([m.brand,m.equipmentType,m.model,m.variant].join(" ")).includes(norm(modelFilter))),[review?.models,modelFilter]);
  const selectedModel=modelsByKey.get(target);
  const selectedPart=partIndex!==""?selectedModel?.parts[Number(partIndex)]:undefined;
  const compatibleExtras=selectedPart&&selectedModel?models.filter(m=>keyFor(m)!==target&&!extra.includes(keyFor(m))&&norm(m.brand)===norm(selectedModel.brand)&&norm(m.equipmentType)===norm(selectedModel.equipmentType)&&norm(m.variant)===norm(selectedModel.variant)&&m.parts.some(p=>norm(p.partNumber)===norm(selectedPart.partNumber)&&p.assembly===selectedPart.assembly)):[];
  const visibleLinks=useMemo(()=>(review?.links||[]).filter(l=>norm([l.sku,l.productId,l.oemPartNumber,l.assembly,...l.modelKeys].join(" ")).includes(norm(linkFilter))),[review?.links,linkFilter]);
  const isFresh=Boolean(audit&&review&&audit.basis===review);
  const ready=Boolean(review&&isFresh&&audit?.ok&&!dirty&&review.models.length&&review.approvalRevision.trim()!=="draft"&&/^[A-Za-z0-9._-]{1,100}$/.test(review.approvalRevision)&&attested&&!busy);
  const locked=Boolean(busy);
  const navigate=(next:Stage)=>{if(locked)return;setError("");setNote("");setStage(next);};
  const editModel=(model?:ApprovedModelReference)=>{
    if(dirty||locked)return;
    setDraft(model?structuredClone(model):blankModel());setOriginalKey(model?keyFor(model):"");setDirty(!model);setEditorKey(k=>k+1);setStage("models");setError("");
  };
  function saveModel(){
    if(!review||!draft)return;
    const validated=validateModelReference(draft);
    if(!validated){setError("Complete and validate the model first.");return;}
    const key=keyFor(validated);
    if(key!==originalKey&&modelsByKey.has(key)){setError("An exact brand, family, model and variant already exists.");return;}
    if(originalKey&&key!==originalKey&&review.links.some(l=>l.modelKeys.includes(originalKey))){setError("Remove existing SKU mappings before changing the exact model identity.");return;}
    changeReview({...review,models:originalKey?models.map(m=>keyFor(m)===originalKey?validated:m):[...models,validated]});
    setDraft(undefined);setDirty(false);setOriginalKey("");setNote("Technical model saved to this local review.");
  }
  function removeModel(key:string){
    if(!review||dirty||locked)return;
    if(review.links.some(l=>l.modelKeys.includes(key))){setError("Remove the linked SKU mappings first.");return;}
    changeReview({...review,models:models.filter(m=>keyFor(m)!==key)});
    if(originalKey===key){setDraft(undefined);setOriginalKey("");}
  }
  function searchProducts(){
    if(!query.trim())return;
    const term=query.trim();void perform<StudioProduct[]>("Searching imported inventory…","search",{query:term},rows=>{setResults(rows);setSearched(term);});
  }
  function inspect(productId:string){
    void perform<StudioIdentity>("Verifying exact product identity…","inspect",{productId},data=>{
      const existing=review?.links.find(l=>l.productId===productId);
      setIdentity(data);setKind(existing?.kind||(data.kind==="part"||data.oem?"part":"machine"));
      const first=existing?.modelKeys[0]||"";setTarget(first);
      const model=modelsByKey.get(first);
      const index=existing?.kind==="part"?model?.parts.findIndex(p=>norm(p.partNumber)===norm(existing.oemPartNumber)&&p.assembly===existing.assembly)??-1:-1;
      setPartIndex(index>=0?String(index):"");setExtra(existing?.modelKeys.slice(1)||[]);setAddTarget("");setLinkVerified(false);setStage("mapping");
    });
  }
  function saveLink(){
    if(!review||!identity||!selectedModel||identity.service||!linkVerified||kind==="part"&&!selectedPart)return;
    const link:ReviewLink={productId:identity.productId,sku:identity.sku,expectedIdentity:identity.expectedIdentity,kind,modelKeys:[target,...(kind==="part"?extra:[])],...(kind==="part"&&selectedPart?{oemPartNumber:selectedPart.partNumber,assembly:selectedPart.assembly}:{})};
    changeReview({...review,links:[...review.links.filter(l=>l.productId!==identity.productId),link]});
    setLinkVerified(false);setIdentity(undefined);setNote("SKU relationship staged. Final validation checks all branch rows and OEM conflicts.");
  }
  function runAudit(){
    if(!review||dirty)return;
    const basis=review;
    void perform<{ok:boolean;report:OnboardingReport}>("Validating complete inventory and technical graph…","audit",{review:basis},result=>{setAudit({...result,basis});setAttested(false);setStage("review");});
  }
  async function publishLocal(){
    if(!localStage||!currentFile.current||!review||!ready||inFlight.current)return;
    inFlight.current=true;setBusy("Building isolated staging database…");setError("");setNote("");
    try{
      const result=await localStage.publish(currentFile.current,review);
      if(alive.current){setLocalResult(result);setNote("Isolated staging index created. No production POS or storefront was modified.");}
    }catch(e){if(alive.current)setError(message(e));}
    finally{inFlight.current=false;if(alive.current)setBusy("");}
  }
  async function downloadLocal(){
    if(!localStage||!localResult||inFlight.current)return;
    inFlight.current=true;setBusy("Preparing staging index download…");setError("");
    try{await localStage.download();}catch(e){if(alive.current)setError(message(e));}
    finally{inFlight.current=false;if(alive.current)setBusy("");}
  }
  const status=catalogue?(audit&&isFresh?audit.ok?"Validation passed":"Action required":"Draft · not validated"):"No inventory imported";
  return <section className="ei-studio" aria-label="Equipment intelligence studio">
    <div className="ei-meta"><span className="ei-status"><span className={"ei-dot"+(isFresh&&audit?.ok?" good":"")}/>{status}</span><span>{catalogue?catalogue.businessAccountId+" · "+catalogue.providerId:"Local draft workspace"}</span>{review&&<button type="button" className="ei-button" disabled={locked||dirty} onClick={()=>saveReviewFile(review,false)}><Download size={15}/> Save draft</button>}</div>
    <nav className="ei-steps" aria-label="Equipment onboarding steps">{steps.map(({id,label,icon:Icon},i)=><button key={id} type="button" aria-current={stage===id?"step":undefined} disabled={locked||id!=="inventory"&&!catalogue} onClick={()=>navigate(id)}><span className="ei-step-icon"><Icon size={19}/></span><span><small>Step {i+1}</small><strong>{label}</strong></span><ArrowRight size={16}/></button>)}</nav>
    {busy&&<div className="ei-busy" role="status"><span className="ei-spinner"/>{busy}</div>}
    {error&&<div className="ei-alert" role="alert"><AlertCircle size={20}/><span>{error}</span><button type="button" className="ei-text-button" onClick={()=>setError("")}>Dismiss</button></div>}
    {note&&<div className="ei-success" role="status"><CheckCircle2 size={18}/>{note}</div>}
    {dirty&&stage!=="models"&&<div className="ei-alert" role="status">An unsaved model edit is retained. <button type="button" className="ei-text-button" onClick={()=>navigate("models")}>Return to model editor</button></div>}
    <fieldset className="ei-content" disabled={locked}>
      {stage==="inventory"&&<div className="ei-panel ei-inventory-panel"><div className="ei-section-head"><div><h2>Attach the retailer's catalogue</h2><p>Use the POS public commerce export. The file is processed on this device and is not uploaded to a server.</p></div></div><div className="ei-import-grid"><div className="ei-import"><FileUp size={29}/><strong>{catalogue?"Replace inventory export":"Import inventory export"}</strong><p>JSON · up to 100 MB / 500,000 rows. Only public projection fields are accepted.</p><label className="ei-button primary file">{catalogue?"Choose new export":"Choose inventory file"}<input type="file" accept="application/json,.json" disabled={dirty} onChange={e=>{importCatalogue(e.target.files?.[0]);e.currentTarget.value="";}}/></label></div><div className="ei-import"><Layers size={29}/><strong>Resume equipment review</strong><p>Import a previously saved review containing exact models and SKU links.</p><label className={"ei-button file"+(!catalogue||dirty?" disabled":"")}>Choose review file<input type="file" accept="application/json,.json" disabled={!catalogue||dirty} onChange={e=>{importReview(e.target.files?.[0]);e.currentTarget.value="";}}/></label></div></div>{catalogue&&<><div className="ei-metrics"><article><span>Published online items</span><strong>{catalogue.publishedOnline.toLocaleString()}</strong></article><article><span>Export rows</span><strong>{catalogue.projectionRows.toLocaleString()}</strong></article><article><span>Duplicate IDs</span><strong>{catalogue.duplicateIdCount.toLocaleString()}</strong></article><article><span>Catalogue revision</span><strong className="ei-revision">{catalogue.revision}</strong></article></div><div className="ei-save-row"><span>Source: {catalogue.businessAccountId} / {catalogue.providerId}</span><button type="button" className="ei-button primary" onClick={()=>navigate("models")}>Manage models <ArrowRight size={16}/></button></div></>}</div>}
      {stage==="models"&&review&&<div className="ei-model-layout"><aside className="ei-panel ei-model-list"><div className="ei-section-head"><h3>Models ({models.length})</h3><button type="button" className="ei-icon-button" title="New model" aria-label="New model" disabled={dirty} onClick={()=>editModel()}><Plus size={20}/></button></div><input className="ei-search" aria-label="Filter models" placeholder="Find model" value={modelFilter} onChange={e=>{setModelFilter(e.target.value);setModelPage(0);}}/><div className="ei-model-rows">{visibleModels.slice(modelPage*20,modelPage*20+20).map(model=><div key={keyFor(model)} className={originalKey===keyFor(model)?"active":""}><button type="button" disabled={dirty} onClick={()=>editModel(model)}><strong>{modelLabel(model)}</strong><small>{model.equipmentType} · {model.parts.length} components{model.diagram?" · Diagram":""}</small></button><button type="button" className="ei-icon-button" title="Remove model" aria-label={"Remove "+modelLabel(model)} disabled={dirty} onClick={()=>removeModel(keyFor(model))}><Trash2 size={15}/></button></div>)}</div><div className="ei-page-controls"><button className="ei-button" type="button" disabled={!modelPage} onClick={()=>setModelPage(p=>p-1)}>Previous</button><button className="ei-button" type="button" disabled={(modelPage+1)*20>=visibleModels.length} onClick={()=>setModelPage(p=>p+1)}>Next</button></div><button type="button" className="ei-button primary" disabled={dirty} onClick={()=>editModel()}><Plus size={16}/> New exact model</button></aside>{draft?<EquipmentModelEditor key={editorKey} draft={draft} onChange={value=>{setDraft(value);setDirty(true);setAttested(false);}} onSave={saveModel} onDiscard={()=>{setDraft(undefined);setDirty(false);setOriginalKey("");setError("");}} busy={locked} dirty={dirty}/>:<div className="ei-panel ei-empty"><Layers size={42}/><h2>{models.length?"Choose a model to manage":"Create your first technical model"}</h2><p>Record an exact model and variant, its components, approved images and assembly hotspots.</p><button type="button" className="ei-button primary" onClick={()=>editModel()}><Plus size={16}/> New model</button>{models.length>0&&<button type="button" className="ei-button" onClick={()=>navigate("mapping")}>Match inventory <ArrowRight size={16}/></button>}</div>}</div>}
      {stage==="mapping"&&review&&<><div className="ei-panel"><div className="ei-section-head"><div><h2>Match real inventory to a model</h2><p>Search published items by exact SKU, model, OEM or product ID. Only manually reviewed relationships are staged.</p></div>{!models.length&&<button type="button" className="ei-button" onClick={()=>navigate("models")}>Create a model first</button>}</div><div className="ei-search-row"><input aria-label="Search inventory" value={query} maxLength={300} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();searchProducts();}}} placeholder="SKU, model, OEM or product name"/><button type="button" className="ei-button primary" disabled={!query.trim()} onClick={searchProducts}><Search size={16}/> Search</button></div>{searched&&<p role="status" className="ei-muted">{results.length?results.length+" result"+(results.length===1?"":"s")+" for "+searched:"No published inventory matches for "+searched+"."}</p>}<div className="ei-result-list">{results.map(p=><button key={p.productId} type="button" onClick={()=>inspect(p.productId)}><span><strong>{p.name}</strong><small>{p.sku} · {p.productId}{p.oem?" · OEM "+p.oem:""}{p.service?" · service record":""}</small></span><ArrowRight size={16}/></button>)}</div>{identity&&<div className="ei-match-editor"><div className="ei-section-head"><div><h3>{identity.name}</h3><p>{identity.sku} · exact product ID {identity.productId}</p></div><button type="button" className="ei-text-button" onClick={()=>setIdentity(undefined)}>Close</button></div><div className="ei-identity"><span>Brand <strong>{identity.brand||"Not supplied"}</strong></span><span>Model <strong>{identity.model||"Not supplied"}</strong></span><span>Variant <strong>{identity.variant||"Not supplied"}</strong></span><span>OEM <strong>{identity.oem||"Not supplied"}</strong></span></div>{identity.service?<p className="ei-error">This is a service record, not a sellable machine or part identity. It cannot be mapped.</p>:<><div className="ei-form-grid"><label>Relationship<select value={kind} onChange={e=>{setKind(e.target.value as "machine"|"part");setTarget("");setPartIndex("");setExtra([]);setLinkVerified(false);}}><option value="machine">Complete machine</option><option value="part">Spare part</option></select></label><label>Exact technical model<select value={target} onChange={e=>{setTarget(e.target.value);setPartIndex("");setExtra([]);setAddTarget("");setLinkVerified(false);}}><option value="">Choose model/variant</option>{models.map(m=><option key={keyFor(m)} value={keyFor(m)}>{modelLabel(m)} · {m.equipmentType}</option>)}</select></label>{kind==="part"&&selectedModel&&<label>Exact OEM component<select value={partIndex} onChange={e=>{setPartIndex(e.target.value);setExtra([]);setAddTarget("");setLinkVerified(false);}}><option value="">Choose component</option>{selectedModel.parts.map((p,i)=><option key={i} value={String(i)}>{p.partNumber} · {p.name} · {p.assembly}</option>)}</select></label>}</div>{kind==="part"&&selectedPart&&<div className="ei-extra-models"><strong>Other reviewed compatible models (same variant scope)</strong>{extra.map(k=><button key={k} type="button" className="ei-button" onClick={()=>{setExtra(prev=>prev.filter(v=>v!==k));setLinkVerified(false);}}>{modelsByKey.get(k)?modelLabel(modelsByKey.get(k)!):k} <Trash2 size={14}/></button>)}{compatibleExtras.length>0&&<div className="ei-search-row"><select aria-label="Additional compatible model" value={addTarget} onChange={e=>setAddTarget(e.target.value)}><option value="">Choose additional model</option>{compatibleExtras.map(m=><option key={keyFor(m)} value={keyFor(m)}>{modelLabel(m)}</option>)}</select><button type="button" className="ei-button" disabled={!addTarget} onClick={()=>{if(compatibleExtras.some(m=>keyFor(m)===addTarget)){setExtra(prev=>[...prev,addTarget]);setAddTarget("");setLinkVerified(false);}}}>Add</button></div>}</div>}<label className="ei-check"><input type="checkbox" checked={linkVerified} disabled={!selectedModel||kind==="part"&&!selectedPart} onChange={e=>setLinkVerified(e.target.checked)}/> I reviewed the exact SKU and model/variant against the authorized source.</label><button type="button" className="ei-button primary" disabled={!selectedModel||kind==="part"&&!selectedPart||!linkVerified} onClick={saveLink}><Link2 size={16}/> Stage relationship</button></>}</div>}</div><div className="ei-panel"><div className="ei-section-head"><h3>Staged SKU links ({review.links.length})</h3><button type="button" className="ei-button" disabled={dirty} onClick={runAudit}>Validate all <ArrowRight size={16}/></button></div><input className="ei-search" aria-label="Filter staged links" placeholder="Search staged SKUs or models" value={linkFilter} onChange={e=>{setLinkFilter(e.target.value);setLinkPage(0);}}/><div className="ei-table-scroll"><table className="ei-table"><thead><tr><th>SKU</th><th>Type</th><th>Relationship</th><th></th></tr></thead><tbody>{visibleLinks.slice(linkPage*20,linkPage*20+20).map(l=><tr key={l.productId}><td><button type="button" className="ei-text-button" onClick={()=>inspect(l.productId)}>{l.sku}</button><small>{l.productId}</small></td><td>{l.kind}</td><td>{l.modelKeys.map(k=>modelsByKey.get(k)?modelLabel(modelsByKey.get(k)!):k).join(", ")}{l.oemPartNumber?" · "+l.oemPartNumber+" · "+l.assembly:""}</td><td><button type="button" className="ei-icon-button" aria-label={"Remove mapping "+l.sku} onClick={()=>changeReview({...review,links:review.links.filter(v=>v.productId!==l.productId)})}><Trash2 size={16}/></button></td></tr>)}</tbody></table></div><div className="ei-page-controls"><span>{visibleLinks.length} matching links</span><button type="button" className="ei-button" disabled={!linkPage} onClick={()=>setLinkPage(p=>p-1)}>Previous</button><button type="button" className="ei-button" disabled={(linkPage+1)*20>=visibleLinks.length} onClick={()=>setLinkPage(p=>p+1)}>Next</button></div></div></>}
      {stage==="review"&&review&&<><div className="ei-panel"><div className="ei-section-head"><div><h2>Validate and prepare publication</h2><p>Validate the complete imported inventory, not just the displayed results. The POS remains the publication authority.</p></div><button type="button" className="ei-button primary" disabled={dirty} onClick={runAudit}><ShieldCheck size={16}/> Run full validation</button></div><label className="ei-revision-input">Review revision<input value={review.approvalRevision} maxLength={100} onChange={e=>changeReview({...review,approvalRevision:e.target.value})} placeholder="e.g. reviewed-2026-12-31"/></label>{audit&&isFresh?<><div className="ei-metrics"><article><span>Machine SKUs</span><strong>{audit.report.counts.machineRows.toLocaleString()}</strong></article><article><span>Approved technical models</span><strong>{audit.report.counts.referenceModels.toLocaleString()}</strong></article><article><span>Mapped machine diagrams</span><strong>{audit.report.counts.machinesWithExplodedView.toLocaleString()}</strong></article><article><span>Technical components</span><strong>{audit.report.counts.technicalParts.toLocaleString()}</strong></article><article><span>Staged SKU links</span><strong>{audit.report.counts.approvedLinks.toLocaleString()}</strong></article><article><span>Ambiguous OEMs</span><strong>{audit.report.counts.ambiguousOEMIdentities.toLocaleString()}</strong></article><article><span>Blocked product IDs</span><strong>{audit.report.blockedProductCount.toLocaleString()}</strong></article><article><span>Review candidates</span><strong>{audit.report.counts.candidateRows.toLocaleString()}</strong></article></div><div className={audit.ok?"ei-success":"ei-alert"} role="status">{audit.ok?<CheckCircle2 size={18}/>:<AlertCircle size={18}/>}<span>{audit.ok?"Validation passed. Ambiguous OEMs remain reference-only; missing stock is not invented.":"Publication blocked. Resolve the issues below and run validation again."}</span></div></>:<p className="ei-muted">A new full validation is required whenever the inventory export or draft changes.</p>}</div>
      {audit&&isFresh&&audit.report.issues.length>0&&<div className="ei-panel"><h3>Resolve validation issues</h3><div className="ei-result-list">{audit.report.issues.slice(0,200).map((issue,i)=><button key={i} type="button" onClick={()=>inspect(issue.productId)}><span><strong>{issue.productId}</strong><small>{issue.code.replaceAll("_"," ").toLowerCase()}</small></span><ArrowRight size={16}/></button>)}</div>{audit.report.issues.length>200&&<p className="ei-muted">First 200 issues shown; resolve and revalidate to continue.</p>}</div>}
      {audit&&isFresh&&audit.report.candidates.length>0&&<div className="ei-panel"><div className="ei-section-head"><div><h3>Possible inventory matches</h3><p>Suggestions only. Choose a result to review the exact identity.</p></div></div><div className="ei-result-list">{audit.report.candidates.map(c=><button key={c.productId} type="button" onClick={()=>inspect(c.productId)}><span><strong>{c.sku}</strong><small>{c.possibleModelKeys.map(k=>modelsByKey.get(k)?modelLabel(modelsByKey.get(k)!):k).join(", ")}</small></span><ArrowRight size={16}/></button>)}</div>{audit.report.candidatesTruncated&&<p className="ei-muted">First 200 candidates shown. Use inventory search for any other item.</p>}</div>}
      <div className="ei-panel ei-publication"><div className="ei-section-head"><div><h3>Reviewed publication handoff</h3><p>Exports only technical models and reviewed SKU identity links, not the imported catalogue. An authorized POS operator must publish using the provider workflow.</p></div></div><label className="ei-check"><input type="checkbox" checked={attested} disabled={!isFresh||!audit?.ok||dirty} onChange={e=>setAttested(e.target.checked)}/> I verified documentation rights, exact model variants, part relationships and that diagram hotspots match the approved hosted images.</label><button type="button" className="ei-button primary" disabled={!ready} onClick={()=>saveReviewFile(review,true)}><Download size={16}/> Export reviewed package</button>{!ready&&<p className="ei-muted">Set a distinct review revision, save all edits, pass validation and confirm evidence before exporting.</p>}<p className="ei-muted">No inventory, pricing, rental reservations or storefront publication is changed from this screen.</p>{localStage&&<div className="ei-local-stage"><h3>Isolated local staging</h3><p>Build a new provider reference database on this computer. This does not contact or publish to the live POS.</p><button type="button" className="ei-button primary" disabled={!ready} onClick={publishLocal}>Build staging index <ArrowRight size={16}/></button>{localResult&&<div className="ei-success"><CheckCircle2 size={18}/><span>{localResult.publishedRows.toLocaleString()} published projection rows · {localResult.publishedRevision}</span><button type="button" className="ei-button" onClick={downloadLocal}><Download size={15}/> Download SQLite index</button></div>}</div>}</div></>}
    </fieldset>
  </section>;
}
