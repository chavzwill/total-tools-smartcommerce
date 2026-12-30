import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AudioLines, Mic, MicOff, Send, X, ChevronDown, Minimize2, Maximize2 } from "lucide-react";
import { getProducts } from "../../data/products";
import { getRentals } from "../../data/rentals";
import { getCommerceDataMode } from "../../data/providerMode";
import { referenceFitmentCatalog } from "../../data/partsReferenceCatalog";
import { buildPartsFitmentIndex } from "../../lib/partsFitment";
import { buildEquipmentFamilies, equipmentHref } from "../../lib/equipmentWorkspace";
import type { AssistantConversationTurn } from "../../backend";
import { getAdvisorResponse } from "../../lib/advisor";
import { getRoute, go } from "../../lib/router";
import { branchAwareHref, getShoppingBranch, setShoppingBranch, SHOPPING_BRANCHES } from "../../lib/shoppingBranch";
import { offersService, storefrontRouteEnabled } from "../../lib/storefrontServices";
import { matchVoiceChoice, parseVoiceCommand, voiceAllowedPath, type VoiceCommand } from "../../lib/voiceCommands";
import { createVoiceLoop, type VoicePhase, type VoiceRecognizer, type VoiceReply } from "../../lib/voiceSession";
import "../../styles/voice-experience.css";

type VoiceWindow=Window&{SpeechRecognition?:new()=>VoiceRecognizer;webkitSpeechRecognition?:new()=>VoiceRecognizer};
type Workspace = {key:string; path:string; handle:(command:VoiceCommand)=>VoiceReply|undefined; prompt?:(question:string)=>string; help?:string};
type VoiceContextValue = {
  open:boolean; compact:boolean; phase:VoicePhase; supported:boolean; status:string; transcript:string; response:string; busy:boolean; allowed:boolean;
  show:()=>void; close:()=>void; toggle:()=>void; minimize:()=>void; expand:()=>void; start:()=>void; stop:()=>void; send:(text:string)=>void;
  register:(read:()=>Workspace)=>()=>void;
};
const VoiceContext=createContext<VoiceContextValue|null>(null);
const recognitionClass=()=>{const w=window as VoiceWindow;return w.SpeechRecognition||w.webkitSpeechRecognition;};
const isSupported=()=>typeof window!=="undefined"&&Boolean(recognitionClass()&&window.speechSynthesis&&typeof SpeechSynthesisUtterance!=="undefined");
const standardHelp="Try: search for generators; open equipment chainsaws; list models; switch to parts; select assembly cylinder; select part by its OEM number; or ask a question. Say stop listening to end voice.";
const modeRoute={buy:"/products",rent:"/rentals",repair:"/repairs",parts:"/parts"} as const;
const modeName={buy:"purchase",rent:"rental",repair:"repair",parts:"parts"} as const;

function openEquipment(query:string) {
  const products=getProducts();
  const models=buildPartsFitmentIndex(products,referenceFitmentCatalog).models;
  const families=buildEquipmentFamilies(products,offersService("rentals")?getRentals():[],models);
  const {matches}=matchVoiceChoice(query,families.map(f=>({label:f.name,value:f})));
  if(matches.length===1){
    go(equipmentHref({family:matches[0].value.name},matches[0].value.products.length?"buy":matches[0].value.models.length?"parts":"rent"));
    return `Opening ${matches[0].label}. You can switch between the available actions.`;
  }
  const params=new URLSearchParams({q:query});go("/equipment?"+params);
  return `Searching equipment for ${query}. Say list equipment to hear the results.`;
}

export function VoiceProvider({children}:{children:ReactNode}) {
  const [open,setOpen]=useState(false);
  const [compact,setCompact]=useState(false);
  const [phase,setPhase]=useState<VoicePhase>("off");
  const [status,setStatus]=useState("Microphone is off.");
  const [transcript,setTranscript]=useState("");
  const [response,setResponse]=useState("");
  const [busy,setBusy]=useState(false);
  const [allowed,setAllowed]=useState(()=>voiceAllowedPath(getRoute().path));
  const [supported]=useState(isSupported);
  const workspace=useRef<(()=>Workspace)|null>(null);
  const lastAnswer=useRef("");
  const requestEpoch=useRef(0);
  const voiceHistory=useRef<{scope:string;turns:AssistantConversationTurn[]}>({scope:"",turns:[]});
  const mounted=useRef(true);
  const loopRef=useRef<ReturnType<typeof createVoiceLoop>|null>(null);
  const executeRef=useRef<(text:string)=>Promise<VoiceReply>>(async()=>({text:"Voice is not ready."}));
  const speakRef=useRef<SpeechSynthesisUtterance|null>(null);
  const register=useCallback((read:()=>Workspace)=>{
    workspace.current=read;
    return ()=>{if(workspace.current===read)workspace.current=null;};
  },[]);
  const current=()=>{
    const value=workspace.current?.();
    return value?.path===getRoute().path?value:undefined;
  };
  const answer=useCallback((text:string)=>{lastAnswer.current=text;setResponse(text);},[]);
  const stop=useCallback(()=>{
    requestEpoch.current++;loopRef.current?.stop();setBusy(false);
  },[]);
  const close=useCallback(()=>{
    stop();setOpen(false);setCompact(false);setTranscript("");setResponse("");lastAnswer.current="";voiceHistory.current={scope:"",turns:[]};
  },[stop]);
  const show=useCallback(()=>{if(voiceAllowedPath(getRoute().path)){setOpen(true);setCompact(false);}},[]);
  const minimize=useCallback(()=>setCompact(true),[]);
  const expand=useCallback(()=>setCompact(false),[]);
  const toggle=useCallback(()=>{if(open&&compact)expand();else if(open)close();else show();},[open,compact,expand,close,show]);
  executeRef.current=async(text)=>{
    if(!voiceAllowedPath(getRoute().path)||document.visibilityState==="hidden")return {text:"Voice is unavailable on this page.",discard:true};
    const command=parseVoiceCommand(text);
    if(command.kind==="stop")return {text:"Voice stopped. Microphone is off.",stop:true};
    if(command.kind==="blocked")return {text:"Voice can help you browse and prepare a request. To pay, submit, reserve, or confirm a transaction, use the review controls yourself."};
    if(command.kind==="repeat")return {text:lastAnswer.current||"There is no previous spoken response."};
    if(command.kind==="help")return {text:current()?.help||standardHelp};
    if(command.kind==="branch"){
      const matches=matchVoiceChoice(command.query,SHOPPING_BRANCHES.map(b=>({label:b,value:b}))).matches;
      if(matches.length!==1)return {text:"Choose an exact shopping branch: "+SHOPPING_BRANCHES.join(", ")+". "};
      setShoppingBranch(matches[0].value);return {text:"Shopping location is now "+matches[0].label+". Stock and pricing still need provider verification."};
    }
    const context=current();
    const contextual=context?.handle(command);if(contextual)return contextual;
    if(command.kind==="mode"){
      const route=modeRoute[command.mode];
      if(!storefrontRouteEnabled(route))return {text:"This retailer does not offer that service."};
      go(branchAwareHref(route,getShoppingBranch()));
      return {text:`Opening ${modeName[command.mode]} options.`};
    }
    if(command.kind==="navigate"){
      if(!storefrontRouteEnabled(command.route))return {text:"This retailer does not offer that service."};
      go(branchAwareHref(command.route,getShoppingBranch()));return {text:"Opening that workspace."};
    }
    if(command.kind==="search"){
      if(!command.query.trim())return {text:"Tell me what you want to find."};
      if(command.target==="equipment")return {text:openEquipment(command.query)};
      const path="/"+(command.target==="products"?"search":command.target);
      if(!storefrontRouteEnabled(path))return {text:"This retailer does not offer that service."};
      go(branchAwareHref(path+"?"+new URLSearchParams({q:command.query}),getShoppingBranch()));
      return {text:`Searching ${command.target} for ${command.query}. Say list results to hear the available options.`};
    }
    if(command.kind==="select"||command.kind==="list"||command.kind==="symptoms"||command.kind==="rental-dates"||command.kind==="fulfilment"){
      return {text:"Open the relevant catalogue or equipment workspace first. Say help for the commands available here."};
    }
    if(command.kind!=="question"||!command.text.trim())return {text:"What would you like to find out?"};
    if(getCommerceDataMode()!=="connected")return {text:"The live adviser is not connected to this design preview. I can still navigate the sample catalogue, open machines, and help you find mapped components."};
    const id=requestEpoch.current, route=window.location.hash, key=context?.key;
    const prompt=context?.prompt?context.prompt(command.text):command.text;
    try{
      const scope=route+"|"+(key||"");
      const history=voiceHistory.current.scope===scope?voiceHistory.current.turns:[];
      const result=await getAdvisorResponse(prompt,history);
      if(id!==requestEpoch.current||route!==window.location.hash||key!==current()?.key)return {text:"Your selection changed.",discard:true};
      if(result.success)voiceHistory.current={scope,turns:[...history,{role:"user",content:command.text},{role:"assistant",content:result.data.summary}].slice(-6) as AssistantConversationTurn[]};
      return {text:result.success?result.data.summary:"The live adviser could not verify an answer. Try a more specific catalogue search."};
    }catch{return {text:"The live adviser is unavailable right now."};}
  };
  if(!loopRef.current){
    loopRef.current=createVoiceLoop({
      recognizer:()=>{const C=recognitionClass();return C?new C():undefined;},
      speak:(text,done)=>{
        if(!isSupported())return false;
        try{
          const speech=text.length>500?text.slice(0,500).replace(/\s+\S*$/,"")+". The rest is shown on screen.":text;
          const utterance=new SpeechSynthesisUtterance(speech);
          utterance.lang=navigator.language||"en-JM";
          utterance.rate=1;utterance.onend=()=>{speakRef.current=null;done();};
          utterance.onerror=()=>{speakRef.current=null;loopRef.current?.stop("Speech output interrupted. Microphone is off.");};
          speakRef.current=utterance;window.speechSynthesis.speak(utterance);return true;
        }catch{return false;}
      },
      cancelSpeech:()=>{
        const utterance=speakRef.current;speakRef.current=null;
        if(utterance){utterance.onend=null;utterance.onerror=null;window.speechSynthesis?.cancel();}
      },
      execute:text=>executeRef.current(text),
      phase:value=>{if(mounted.current)setPhase(value);},
      status:message=>{if(mounted.current)setStatus(message);},
      heard:text=>{if(mounted.current)setTranscript(text);},
      answer:text=>{if(mounted.current)answer(text);},
      language:()=>navigator.language||"en-JM",
    });
  }
  const start=useCallback(()=>{
    if(!supported||!voiceAllowedPath(getRoute().path)||document.visibilityState==="hidden")return;
    requestEpoch.current++;setBusy(false);setTranscript("");setResponse("");lastAnswer.current="";voiceHistory.current={scope:"",turns:[]};
    setOpen(true);setCompact(false);loopRef.current?.start();
  },[supported]);
  const send=useCallback(async(raw:string)=>{
    const text=raw.trim().slice(0,500);if(!text||!voiceAllowedPath(getRoute().path))return;
    // Keyboard mode is silent; stop the mic before using it.
    stop();setTranscript(text);setBusy(true);setStatus("Processing typed command. Microphone is off.");
    const token=requestEpoch.current;
    try{
      const reply=await executeRef.current(text);
      // Discard anything invalidated by stop, close, another command or route change.
      if(!mounted.current||!voiceAllowedPath(getRoute().path)||reply.discard||requestEpoch.current!==token)return;
      answer(reply.text);setStatus("Microphone is off.");
    }finally{if(mounted.current&&requestEpoch.current===token)setBusy(false);}
  },[answer,stop]);
  useEffect(()=>{
    mounted.current=true;
    const onRoute=()=>{const permitted=voiceAllowedPath(getRoute().path);setAllowed(permitted);if(!permitted)close();};
    const onHidden=()=>{if(document.visibilityState==="hidden"){stop();setTranscript("");setResponse("");lastAnswer.current="";voiceHistory.current={scope:"",turns:[]};}};
    const onPageHide=()=>stop();
    const onSensitiveFocus=(event:FocusEvent)=>{
      const element=event.target;
      if(element instanceof HTMLElement&&element.matches('input[type="password"],input[type="email"],input[type="tel"],input[autocomplete*="cc-"],input[autocomplete="one-time-code"],input[autocomplete="street-address"],input[autocomplete="name"]')){
        stop();setTranscript("");setResponse("");lastAnswer.current="";voiceHistory.current={scope:"",turns:[]};
      }
    };
    window.addEventListener("hashchange",onRoute);document.addEventListener("visibilitychange",onHidden);window.addEventListener("pagehide",onPageHide);document.addEventListener("focusin",onSensitiveFocus);
    return()=>{mounted.current=false;loopRef.current?.stop();requestEpoch.current++;window.removeEventListener("hashchange",onRoute);document.removeEventListener("visibilitychange",onHidden);window.removeEventListener("pagehide",onPageHide);document.removeEventListener("focusin",onSensitiveFocus);};
  },[close,stop]);
  const value=useMemo(()=>({open,compact,phase,supported,status,transcript,response,busy,allowed,show,close,toggle,minimize,expand,start,stop,send,register}),[open,compact,phase,supported,status,transcript,response,busy,allowed,show,close,toggle,minimize,expand,start,stop,send,register]);
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

/** Register only semantically exposed page actions; no DOM clicking or arbitrary AI-generated execution. */
export function useVoiceWorkspace(value:Workspace) {
  const context=useContext(VoiceContext);
  const current=useRef(value);
  useLayoutEffect(()=>{current.current=value;});
  const register=context?.register;
  useLayoutEffect(()=>register?.(()=>current.current),[register,value.path]);
}

export function VoiceTrigger({variant="header"}:{variant?:"header"|"home"|"mobile"}={}) {
  const v=useContext(VoiceContext);if(!v||!v.allowed)return null;
  const live=v.phase!=="off";
  return <button className={"sc-voice-trigger sc-voice-trigger--"+variant+(live?" is-active":"")} type="button" onClick={v.toggle} aria-label={v.open&&!v.compact?"Close voice controls and turn off microphone":live?"Voice session active. Open voice controls":"Talk to SmartCommerce"} aria-expanded={v.open&&!v.compact} aria-controls="sc-voice-panel" title="Talk to SmartCommerce">{live?<AudioLines size={19} aria-hidden="true"/>:<Mic size={19} aria-hidden="true"/>}<span>{live?"Voice on":variant==="home"?"Talk to SmartCommerce":"Talk"}</span></button>;
}

export function VoicePanel() {
  const v=useContext(VoiceContext);
  const [draft,setDraft]=useState("");
  useEffect(()=>{if(!v?.open)setDraft("");},[v?.open]);
  if(!v?.open||!v.allowed)return null;
  const active=v.phase!=="off";
  if(v.compact)return <section className="sc-voice-panel sc-voice-panel--compact" id="sc-voice-panel" aria-label="Voice companion">
    <button type="button" className="sc-voice-compact-status" onClick={v.expand} aria-label="Expand voice controls"><AudioLines size={20}/><span><strong>{active?v.status:"Talk to SmartCommerce"}</strong>{v.response&&<small>{v.response}</small>}</span><Maximize2 size={18}/></button>
    <button type="button" className="sc-voice-compact-close" onClick={v.close} aria-label="Close voice and turn off microphone">{active?<MicOff size={20}/>:<X size={20}/>}</button>
  </section>;
  return <section className="sc-voice-panel" id="sc-voice-panel" aria-label="Talk to SmartCommerce">
    <header><div className="sc-voice-title"><AudioLines size={22} aria-hidden="true"/><h2>Talk to SmartCommerce</h2></div><div className="sc-voice-window-actions"><button type="button" onClick={v.minimize} aria-label="Minimize voice controls without stopping session"><Minimize2 size={19}/></button><button type="button" onClick={v.close} aria-label="Close voice and turn off microphone"><X size={21}/></button></div></header>
    <div className="sc-voice-body">
      <div className="sc-voice-state" role="status" aria-live="polite"><span className={"sc-voice-indicator"+(active?" is-on":"")}/>{v.status}</div>
      {!active&&<p className="sc-voice-note">{v.supported?"Your browser may process audio through its speech service. Start voice only when you're ready; use it for browsing, not sensitive information.":"Hands-free speech is not supported in this browser. You can use your keyboard microphone to dictate a command, or open the site in a browser with speech recognition."}</p>}
      {v.transcript&&<div className="sc-voice-turn"><strong>You said</strong><p>{v.transcript}</p></div>}
      {v.response&&<div className="sc-voice-turn sc-voice-response" aria-live="polite"><strong>SmartCommerce</strong><p>{v.response}</p></div>}
      <button type="button" className={"sc-voice-mic"+(active?" is-active":"")} disabled={!active&&(!v.supported||v.busy)} onClick={active?v.stop:v.start}>{active?<MicOff size={20}/>:<Mic size={20}/>} {active?"Stop voice":"Start hands-free voice"}</button>
      <form onSubmit={e=>{e.preventDefault();const value=draft.trim();if(value){setDraft("");v.send(value);}}}><label className="tt-sr-only" htmlFor="sc-voice-typed">Type a command</label><input id="sc-voice-typed" type="text" value={draft} maxLength={500} onChange={e=>setDraft(e.target.value)} placeholder="Or type a command" autoComplete="off"/><button aria-label="Send typed command" type="submit" disabled={!draft.trim()||v.busy}><Send size={18}/></button></form>
      <details className="sc-voice-examples"><summary>What can I say? <ChevronDown size={15}/></summary><p>“Search for generators”<br/>“Open equipment chainsaws”<br/>“Switch to parts”<br/>“Select assembly cylinder”<br/>“List parts”<br/>“Stop listening”</p><p>Voice commands are currently in English. Orders, reservations and payments require review.</p></details>
    </div>
  </section>;
}
