import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = p => readFile(new URL("../"+p, import.meta.url), "utf8");
const [home, mobile, voice, css] = await Promise.all([
  read("src/components/HeroExperienceV3.tsx"),
  read("src/components/layout/MobileCommerceNav.tsx"),
  read("src/components/voice/VoiceExperience.tsx"),
  read("src/styles/commerce-2040.css")
]);
assert.match(home, /<VoiceTrigger variant="home"\/>/);
assert.match(mobile, /<VoiceTrigger variant="mobile"\/>/);
assert.match(mobile, /voiceAllowedPath\(path\)\?1:0/);
assert.match(css, /sc-mobile-commerce-nav \.sc-voice-trigger--mobile\{display:flex!important/);
assert.match(voice, /if\(open&&compact\)expand\(\)/);
assert.match(voice, /const minimize=useCallback\(\(\)=>setCompact\(true\)/);
assert.match(home, /setFocusedFamily\(f.name\);setStageMode\("buy"\)/);
assert.match(home, /setStageMode\(machineMode/);
assert.match(home, /<EquipmentVisual family=\{focused.name\}/);
assert.match(home, /getProducts\(\)\.filter/);
assert.match(home, /offersService\(item.service\)/);
assert.match(css, /tt-guided-launcher\{position:relative!important/);
console.log("2040 workspace, visible mobile voice destination, companion collapse, contextual machine actions and catalogue match regressions passed.");
