/** Merchant-owned discovery preferences, not POS capabilities or authorization. */
export type OptionalService="rentals"|"repairs";
export function parseStorefrontServices(raw: unknown): ReadonlySet<OptionalService> {
  // Preserve the existing Total Tools deployment when no override is supplied.
  if(raw===undefined) return new Set(["rentals","repairs"]);
  if(typeof raw!=="string") return new Set();
  const entries=raw.toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
  return new Set(entries.filter((x):x is OptionalService=>x==="rentals"||x==="repairs"));
}
export function serviceForRoute(route:string): OptionalService|undefined {
  const [path]=route.split("?");
  if(path==="/rentals"||path.startsWith("/rental/")) return "rentals";
  if(path==="/repairs") return "repairs";
}
export const storefrontServices=parseStorefrontServices(import.meta.env.VITE_SMARTCOMMERCE_SERVICES);
export const offersService=(service:OptionalService)=>storefrontServices.has(service);
export function storefrontRouteEnabled(route:string) {
  const service=serviceForRoute(route);
  return !service||offersService(service);
}
