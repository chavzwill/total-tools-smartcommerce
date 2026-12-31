/** Device-specific adapters keep the voice session testable without a microphone. */
export interface VoiceRecognizer {
  lang:string; continuous:boolean; interimResults:boolean; maxAlternatives:number;
  onstart:(()=>void)|null;
  onend:(()=>void)|null;
  onerror:((event:{error?:string})=>void)|null;
  onresult:((event:{resultIndex:number;results:ArrayLike<{isFinal:boolean;0:{transcript:string;confidence?:number}}>})=>void)|null;
  start():void; abort():void;
}
export type VoicePhase = "off"|"starting"|"listening"|"thinking"|"speaking";
export type VoiceReply = {text:string;stop?:boolean;discard?:boolean};
export type VoiceLoopOptions = {
  recognizer:()=>VoiceRecognizer|undefined;
  speak:(text:string,done:()=>void)=>boolean;
  cancelSpeech:()=>void;
  execute:(text:string)=>Promise<VoiceReply>;
  phase:(value:VoicePhase)=>void;
  status:(message:string)=>void;
  heard:(text:string)=>void;
  answer:(text:string)=>void;
  language:()=>string;
  setTimer?:(fn:()=>void,ms:number)=>unknown;
  clearTimer?:(id:unknown)=>void;
};
export function createVoiceLoop(options:VoiceLoopOptions) {
  let active=false, epoch=0, recognizer:VoiceRecognizer|undefined, timer:unknown;
  let startedAt=0;
  const schedule=options.setTimer||((fn,ms)=>setTimeout(fn,ms));
  const clear=options.clearTimer||((id)=>clearTimeout(id as ReturnType<typeof setTimeout>));
  const clearTimeoutSafe=()=>{if(timer!==undefined){clear(timer);timer=undefined;}};
  function disconnect(){
    if(!recognizer)return;
    const old=recognizer;recognizer=undefined;
    old.onstart=null;old.onend=null;old.onerror=null;old.onresult=null;
    try{old.abort();}catch{/* Speech service can already be stopped. */}
  }
  function stop(message="Voice stopped. Microphone is off."){
    active=false;epoch++;clearTimeoutSafe();disconnect();options.cancelSpeech();options.phase("off");options.status(message);
  }
  function begin(){
    if(!active)return;
    if(Date.now()-startedAt>10*60_000){stop("Voice session ended after ten minutes. Start again to continue.");return;}
    clearTimeoutSafe();disconnect();
    const id=epoch;
    let created:VoiceRecognizer|undefined;
    try{created=options.recognizer();}catch{stop("Voice recognition could not initialize. Type a command instead.");return;}
    const r=created;
    if(!r){stop("Speech recognition is unavailable in this browser. Type a command below.");return;}
    recognizer=r;r.lang=options.language();r.continuous=false;r.interimResults=false;r.maxAlternatives=1;
    let consumed=false;
    const valid=()=>active&&id===epoch&&recognizer===r;
    r.onstart=()=>{if(valid()){options.phase("listening");options.status("Listening — say a command, or say stop listening.");}};
    r.onerror=event=>{if(!valid())return;const e=event.error;
      stop(e==="not-allowed"||e==="service-not-allowed"?"Microphone or speech permission was not granted. Type a command or enable voice again.":e==="no-speech"?"No speech detected. Microphone is off; start again when ready.":"Speech recognition stopped. Type a command or start voice again.");
    };
    r.onend=()=>{if(valid()&&!consumed)stop("Listening ended. Microphone is off; start voice again.");};
    r.onresult=event=>{
      if(!valid()||consumed)return;
      const result=event.results[event.resultIndex];
      if(!result?.isFinal)return;
      const text=result[0]?.transcript?.trim().slice(0,500)||"";
      if(!text){stop("No command was recognized. Start voice again.");return;}
      consumed=true;
      // Shut down recognition *before* processing or speaking to avoid recognizing our own audio.
      disconnect();clearTimeoutSafe();options.heard(text);options.phase("thinking");options.status("Processing your command. Microphone paused.");
      void options.execute(text).then(reply=>{
        if(!active||id!==epoch)return;
        if(reply.discard){stop("The page changed. Start voice again when ready.");return;}
        options.answer(reply.text);
        if(reply.stop){stop(reply.text);return;}
        options.phase("speaking");options.status("Responding. Microphone paused.");
        let completed=false;
        const resume=()=>{
          if(completed||!active||id!==epoch)return;
          completed=true;clearTimeoutSafe();
          // A new recognizer is created only after audio is finished.
          begin();
        };
        const spoken=options.speak(reply.text,resume);
        if(!spoken){stop("Spoken replies are unavailable. Read the response and start voice again.");return;}
        // If a speech engine never signals completion, fail closed rather than reopen the mic over its audio.
        if(!completed)timer=schedule(()=>{if(active&&id===epoch)stop("Spoken response timed out. Microphone is off.");},35_000);
      }).catch(()=>{if(active&&id===epoch)stop("The command could not be completed. Microphone is off.");});
    };
    try{
      options.phase("starting");options.status("Starting voice — waiting for microphone permission.");
      r.start();
      timer=schedule(()=>{if(valid())stop("Listening timed out. Microphone is off; start again when ready.");},45_000);
    }catch{stop("Voice could not start. Type a command or try again.");}
  }
  return {
    start(){if(active)return;active=true;epoch++;startedAt=Date.now();begin();},
    stop,
    get active(){return active;},
  };
}
