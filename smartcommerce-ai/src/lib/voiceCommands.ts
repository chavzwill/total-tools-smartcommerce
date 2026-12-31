/** Voice is a read-only/draft navigation interface, never a transaction executor. */
export type VoiceMode = "buy"|"rent"|"parts"|"repair";
export type VoiceTarget = "family"|"model"|"product"|"rental"|"assembly"|"part"|"result";
export type VoiceCommand =
  | {kind:"stop"} | {kind:"help"} | {kind:"repeat"} | {kind:"blocked"}
  | {kind:"navigate"; route: "/"|"/equipment"|"/products"|"/rentals"|"/repairs"|"/parts"|"/project-studio"|"/commercial"|"/categories"}
  | {kind:"search"; query:string; target:"products"|"rentals"|"parts"|"equipment"}
  | {kind:"mode"; mode:VoiceMode}
  | {kind:"list"; target:VoiceTarget}
  | {kind:"select"; target:VoiceTarget; query:string}
  | {kind:"symptoms"; text:string}
  | {kind:"rental-dates"; start:string; end:string}
  | {kind:"fulfilment"; value:"pickup"|"delivery"}
  | {kind:"branch"; query:string}
  | {kind:"question"; text:string};

const modeWords:Record<string,VoiceMode>={buy:"buy",purchase:"buy",rent:"rent",rental:"rent",rentals:"rent",parts:"parts",repair:"repair",repairs:"repair"};
const targetWords:Record<string,VoiceTarget>={family:"family",families:"family",equipment:"family",machine:"family",machines:"family",model:"model",models:"model",product:"product",products:"product",rental:"rental",rentals:"rental",asset:"rental",assets:"rental",assembly:"assembly",assemblies:"assembly",component:"part",components:"part",part:"part",parts:"part",result:"result",results:"result"};
const routes:Record<string,Extract<VoiceCommand,{kind:"navigate"}>["route"]>={home:"/",homepage:"/",equipment:"/equipment",catalogue:"/products",catalog:"/products",shop:"/products",products:"/products",rentals:"/rentals",repairs:"/repairs",parts:"/parts",departments:"/categories",categories:"/categories",projects:"/project-studio","project planner":"/project-studio",commercial:"/commercial",business:"/commercial"};
const clean=(text:string)=>text.trim().replace(/[.!?]+$/,"").trim().slice(0,500);
const removeArticle=(text:string)=>text.replace(/^(?:a|an|the)\s+/i,"").trim();
export function parseVoiceCommand(raw:string):VoiceCommand {
  const text=clean(raw);
  const plain=text.toLowerCase().replace(/\s+/g," ");
  // Any request to transact stays outside this capability, including polite variants.
  if (/\b(?:checkout|check out|pay|payment|confirm (?:the |my )?(?:order|reservation|rental|payment|repair)|place (?:the |an |my )?order|complete (?:the |my )?purchase|buy (?:it|this|now)|purchase (?:it|this|now)|add (?:it|this|.+?) to (?:my |the )?cart|reserve (?:it|this|now)|book (?:it|this|now)|submit|cancel (?:my |the )?(?:order|rental|repair|reservation)|sign (?:in|out)|log (?:in|out))\b/i.test(text)) return {kind:"blocked"};
  if (/^(?:(?:please )?stop(?: listening| voice(?: mode)?)?|turn off voice|end (?:voice|session))$/i.test(plain)) return {kind:"stop"};
  if (/^(?:help|what can i say|what can you do|voice commands)$/i.test(plain)) return {kind:"help"};
  if (/^(?:repeat|say that again|repeat that)$/i.test(plain)) return {kind:"repeat"};
  const dates=text.match(/^(?:set|choose) (?:rental )?dates (?:from )?(.+?) (?:to|through|until) (.+)$/i);
  if(dates)return {kind:"rental-dates",start:parseSpokenDate(dates[1]),end:parseSpokenDate(dates[2])};
  const fulfilment=plain.match(/^(?:choose|select|set) (?:fulfilment |fulfillment )?(pickup|pick up|delivery)$/);
  if(fulfilment)return {kind:"fulfilment",value:fulfilment[1]==="delivery"?"delivery":"pickup"};
  const branch=text.match(/^(?:choose|select|change to|set) (?:shopping )?(?:branch|location) (.+)$/i);
  if(branch)return {kind:"branch",query:clean(branch[1])};
  const mode=plain.match(/^(?:(?:switch to|show|open) )?(buy|purchase|rent|rental|rentals|parts|repair|repairs)(?: mode| options| tab)?$/);
  if(mode) return {kind:"mode",mode:modeWords[mode[1]]};
  const nav=plain.match(/^(?:(?:go to|open|show me|show) )?(.+)$/);
  if(nav&&Object.hasOwn(routes,nav[1]))return {kind:"navigate",route:routes[nav[1]]};
  const listing=plain.match(/^(?:list|read|show|what are the|what are my) (?:the |all |available )?(families|equipment|machines|models|products|rentals|assets|assemblies|components|parts|results)$/);
  if(listing)return {kind:"list",target:targetWords[listing[1]]};
  const selection=text.match(/^(?:select|choose|open|show|inspect) (?:the )?(family|machine|model|product|rental|asset|assembly|component|part|result)\s+(.+)$/i);
  if(selection)return {kind:"select",target:targetWords[selection[1].toLowerCase()],query:clean(selection[2])};
  const symptoms=text.match(/^(?:(?:describe|record|set) (?:the )?symptoms?|(?:report|describe) (?:the )?problem)[: ,]+(.+)$/i);
  if(symptoms)return {kind:"symptoms",text:clean(symptoms[1])};
  const equipment=text.match(/^(?:find|search(?: for)?|open|show me|show) equipment\s+(.+)$/i);
  if(equipment)return {kind:"search",target:"equipment",query:removeArticle(clean(equipment[1]))};
  const rental=text.match(/^(?:(?:i (?:want|need|would like) to |can i )?rent|find (?:a )?rental(?: for)?|search rentals(?: for)?)\s+(.+)$/i);
  if(rental&&!/\b(?:for|from|until|tomorrow|today|next)\b/i.test(rental[1]))return {kind:"search",target:"rentals",query:removeArticle(clean(rental[1]))};
  const parts=text.match(/^(?:find|search(?: for)?|show me) parts(?: for)?\s+(.+)$/i);
  if(parts)return {kind:"search",target:"parts",query:removeArticle(clean(parts[1]))};
  const search=text.match(/^(?:find|search(?: for)?|show me|look for|i (?:want|need) to buy)\s+(.+)$/i);
  if(search)return {kind:"search",target:"products",query:removeArticle(clean(search[1]))};
  return {kind:"question",text};
}

/** Explicit calendar dates only: never silently infer a year or relative date. */
export function parseSpokenDate(raw:string) {
  const text=raw.trim().toLowerCase().replace(/,/g,"").replace(/(\d)(st|nd|rd|th)\b/g,"$1");
  const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
  const iso=text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const natural=text.match(/^([a-z]+) (\d{1,2}) (\d{4})$/);
  const reversed=text.match(/^(\d{1,2}) ([a-z]+) (\d{4})$/);
  const makeMonth=(m:string)=>months.findIndex(v=>m===v||m===v.slice(0,3))+1;
  const components=iso?[+iso[1],+iso[2],+iso[3]]:natural?[+natural[3],makeMonth(natural[1]),+natural[2]]:reversed?[+reversed[3],makeMonth(reversed[2]),+reversed[1]]:undefined;
  if(!components)return "";
  const [y,m,d]=components;if(y<1900||y>2199||m<1||m>12||d<1||d>31)return "";
  const date=new Date(Date.UTC(y,m-1,d));if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return "";
  return [String(y),String(m).padStart(2,"0"),String(d).padStart(2,"0")].join("-");
}

export function voiceKey(value:string) {
  return value.normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/\s+/g," ");
}
export type VoiceChoice<T>={label:string;aliases?:string[];value:T};
export function matchVoiceChoice<T>(query:string, choices:VoiceChoice<T>[]) {
  const q=voiceKey(query);
  if(!q)return {matches:[] as VoiceChoice<T>[]};
  const keys=(c:VoiceChoice<T>)=>[c.label,...(c.aliases||[])].map(voiceKey);
  const compact=(v:string)=>v.replace(/ /g,"");
  const exact=choices.filter(c=>keys(c).some(v=>v===q||compact(v)===compact(q)));
  if(exact.length) return {matches:exact};
  // Only match whole tokens; never select an ambiguous machine or part.
  const requested=q.split(" ").map(v=>v.replace(/s$/,""));
  return {matches:choices.filter(c=>keys(c).some(v=>{const words=v.split(" ").map(w=>w.replace(/s$/,""));return requested.every(t=>words.includes(t));}))};
}
export function describeVoiceChoices<T>(choices:VoiceChoice<T>[], label:string) {
  const shown=choices.slice(0,6).map(c=>c.label);
  return choices.length ? `${choices.length} ${label}. ${shown.join(". ")}.${choices.length>shown.length?" More options are shown on screen.":""}` : `No ${label} are available in this view.`;
}
/** Voice stays out of account, checkout, staff, end-customer repair authorization and other private workflows. */
export function voiceAllowedPath(path:string) {
  return ["/","/equipment","/products","/search","/parts","/rentals","/repairs","/commercial","/categories","/compare","/deals","/assistant","/project-studio","/product-match"].includes(path)
    || /^\/(?:product|category|rental)\/[^/]+$/.test(path);
}
