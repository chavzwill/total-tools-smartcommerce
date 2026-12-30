import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function load(path) {
  const source=await readFile(new URL(path,import.meta.url),"utf8");
  const code=ts.transpileModule(source,{fileName:path,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
  return import("data:text/javascript;base64,"+Buffer.from(code).toString("base64"));
}
const {parseVoiceCommand,matchVoiceChoice,parseSpokenDate,voiceAllowedPath,describeVoiceChoices}=await load("../src/lib/voiceCommands.ts");
const cases=[
 ["Search for generators",{kind:"search",target:"products",query:"generators"}],
 ["find a 1/2 inch PVC pipe",{kind:"search",target:"products",query:"1/2 inch PVC pipe"}],
 ["I need to rent a pressure washer",{kind:"search",target:"rentals",query:"pressure washer"}],
 ["open equipment chainsaws",{kind:"search",target:"equipment",query:"chainsaws"}],
 ["find parts for MS 362",{kind:"search",target:"parts",query:"MS 362"}],
 ["switch to parts",{kind:"mode",mode:"parts"}],
 ["show purchase options",{kind:"mode",mode:"buy"}],
 ["list models",{kind:"list",target:"model"}],
 ["list assemblies",{kind:"list",target:"assembly"}],
 ["select assembly cylinder",{kind:"select",target:"assembly",query:"cylinder"}],
 ["select part 1140 030 2002",{kind:"select",target:"part",query:"1140 030 2002"}],
 ["select model PGD12000E",{kind:"select",target:"model",query:"PGD12000E"}],
 ["describe symptoms: loses power",{kind:"symptoms",text:"loses power"}],
 ["set rental dates January 2 2027 to January 5 2027",{kind:"rental-dates",start:"2027-01-02",end:"2027-01-05"}],
 ["set rental dates 2027-02-30 to 2027-03-02",{kind:"rental-dates",start:"",end:"2027-03-02"}],
 ["choose delivery",{kind:"fulfilment",value:"delivery"}],
 ["select branch Kingston",{kind:"branch",query:"Kingston"}],
 ["stop listening",{kind:"stop"}],
 ["go to home",{kind:"navigate",route:"/"}],
 ["What generator can run my refrigerator?",{kind:"question",text:"What generator can run my refrigerator"}],
];
for(const [raw,expected] of cases)assert.deepEqual(parseVoiceCommand(raw),expected,raw);
for(const text of ["pay now","reserve this","please place an order", "confirm my rental","checkout","submit repair","add this to my cart","buy it now","log in","sign out"])assert.equal(parseVoiceCommand(text).kind,"blocked",text);
for(const [raw,expected] of [["2027-02-28","2027-02-28"],["February 29 2028","2028-02-29"],["2 Jan 2027","2027-01-02"],["tomorrow",""],["Feb 29 2027",""],["2027-00-25",""],["January 5",""]])assert.equal(parseSpokenDate(raw),expected,raw);
const choices=[{label:"Piston 47 mm",aliases:["1140 030 2002"],value:1},{label:"Cylinder with piston",aliases:["1140 020 1208"],value:2}];
assert.equal(matchVoiceChoice("11400302002",choices).matches[0].value,1);
assert.equal(matchVoiceChoice("piston",choices).matches.length,2,"ambiguous label must not choose");
assert.equal(matchVoiceChoice("fuel filter",choices).matches.length,0);
assert.equal(matchVoiceChoice("MS 362",[{label:"STIHL MS 362 C",aliases:["MS362"],value:"model"}]).matches[0].value,"model");
assert.equal(matchVoiceChoice("generator",[{label:"Generators",value:1}]).matches[0].value,1);
assert.match(describeVoiceChoices(choices,"components"),/2 components/);
for(const path of ["/account","/checkout","/cart","/operations","/operations/admin","/repair-authorization","/commercial/accounting","/couriers","/product/","/rental/x/checkout"])assert.equal(voiceAllowedPath(path),false,path);
for(const path of ["/","/equipment","/products","/search","/product/abc","/rentals","/rental/123"])assert.equal(voiceAllowedPath(path),true,path);
console.log("Voice commands, dynamic catalogue identity matching, safe draft dates, and sensitive route restrictions passed.");

const {createVoiceLoop}=await load("../src/lib/voiceSession.ts");
class FakeRecognizer {
  starts=0;aborts=0;
  start(){this.starts++;this.onstart?.();}
  abort(){this.aborts++;this.onend?.();}
  result(text){this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript:text}}]});}
  error(error){this.onerror?.({error});}
}
let recognizers=[], phases=[], statuses=[], answers=[], heard=[], spoken=[], pendingSpeech, executed=[];
let pendingExec, timers=new Map(),timerID=0;
const options={
 recognizer(){const r=new FakeRecognizer();recognizers.push(r);return r;},
 speak(text,done){spoken.push(text);pendingSpeech=done;return true;},
 cancelSpeech(){pendingSpeech=undefined;},
 async execute(text){executed.push(text);if(text==="wait")return new Promise(resolve=>{pendingExec=resolve;});return text==="stop listening"?{text:"Stopped",stop:true}:{text:"Response "+text};},
 phase(v){phases.push(v);},status(v){statuses.push(v);},heard(v){heard.push(v);},answer(v){answers.push(v);},
 language:()=>"en-JM",setTimer(fn){const id=++timerID;timers.set(id,fn);return id;},clearTimer(id){timers.delete(id);},
};
const loop=createVoiceLoop(options);
assert.equal(recognizers.length,0,"no listening on construction");
loop.start();assert.equal(recognizers.length,1);assert.equal(phases.at(-1),"listening");
loop.start();assert.equal(recognizers.length,1,"duplicate start ignored");
const first=recognizers[0],stale=first.onresult;first.result("open equipment chainsaws");await Promise.resolve();await Promise.resolve();
assert.equal(first.aborts,1,"recognition aborted before speech");
assert.equal(phases.at(-1),"speaking");assert.equal(recognizers.length,1,"no overlapping mic and speaker");
assert.deepEqual(heard,["open equipment chainsaws"]);
stale({resultIndex:0,results:[{isFinal:true,0:{transcript:"duplicate"}}]});await Promise.resolve();
assert.equal(executed.length,1,"duplicate stale recognition ignored");
pendingSpeech();assert.equal(recognizers.length,2,"resume after emitted response");assert.equal(phases.at(-1),"listening");
recognizers[1].result("stop listening");await Promise.resolve();await Promise.resolve();
assert.equal(loop.active,false);assert.equal(phases.at(-1),"off");assert.equal(recognizers.length,2,"spoken stop never restarts");
loop.start();recognizers.at(-1).error("not-allowed");assert.equal(loop.active,false);assert.match(statuses.at(-1),/permission/);
loop.start();recognizers.at(-1).error("no-speech");assert.equal(loop.active,false);
loop.start();recognizers.at(-1).result("wait");assert.equal(phases.at(-1),"thinking");loop.stop();pendingExec({text:"late unwanted response"});await Promise.resolve();await Promise.resolve();assert.notEqual(answers.at(-1),"late unwanted response");
loop.start();recognizers.at(-1).result("test timeout");await Promise.resolve();await Promise.resolve();assert.equal(phases.at(-1),"speaking");const timeout=[...timers.values()].at(-1);timeout();assert.equal(loop.active,false);assert.match(statuses.at(-1),/timed out/);
const count=recognizers.length;pendingSpeech?.();assert.equal(recognizers.length,count);
const unsupported=createVoiceLoop({...options,recognizer:()=>undefined});unsupported.start();assert.equal(unsupported.active,false);
console.log("Opt-in voice lifecycle, microphone/speaker exclusion, re-listen, duplicate suppression, stale response, denial, timeout, and voice stop passed.");

const read=(file)=>readFile(new URL(file,import.meta.url),"utf8");
const app=await read("../src/components/voice/VoiceExperience.tsx");
assert.match(app,/visibilitychange/);assert.match(app,/pagehide/);assert.match(app,/voiceAllowedPath/);assert.match(app,/getAdvisorResponse\(prompt,history\)/);
assert.doesNotMatch(app,/localStorage|sessionStorage|MediaRecorder|getUserMedia|addPersistentCartItem|\.post\(/);
const workspace=await read("../src/pages/EquipmentWorkspace.tsx");
assert.match(workspace,/useVoiceWorkspace/);assert.match(workspace,/machineAssistantPrompt\(machine,mode,assembly,question,part\?\.name,part\?\.partNumber\)/);assert.match(workspace,/Nothing has been submitted/);
console.log("Voice privacy and action-boundary integration checks passed.");
