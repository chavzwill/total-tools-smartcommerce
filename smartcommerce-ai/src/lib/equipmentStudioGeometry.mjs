// Positions are percentages of the image's actual rendered content, not its
// surrounding stage. The same coordinates work at all viewport sizes.
const bounded=v=>Math.round(Math.max(0,Math.min(100,v))*10)/10;
export function hotspotCoordinates(clientX,clientY,rect){
  if(!rect||![clientX,clientY,rect.left,rect.top,rect.width,rect.height].every(Number.isFinite)||rect.width<=0||rect.height<=0)return undefined;
  return {x:bounded((clientX-rect.left)/rect.width*100),y:bounded((clientY-rect.top)/rect.height*100)};
}
