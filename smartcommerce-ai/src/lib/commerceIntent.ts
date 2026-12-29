import { branchAwareHref, type ShoppingBranch } from "./shoppingBranch";

export type CommerceIntent = "guided" | "catalogue";

/** Explicit modes: no keyword classifier may silently redirect or discard a user's task. */
export function commerceIntentHref(intent: CommerceIntent, input: string, branch: ShoppingBranch): string {
  const value = input.trim();
  if (intent === "guided") {
    return value ? `/assistant?prompt=${encodeURIComponent(value)}` : "/assistant";
  }
  return branchAwareHref(value ? `/search?q=${encodeURIComponent(value)}` : "/products", branch);
}

// An ephemeral, single-use handoff: no image bytes or filenames in a URL or persistent storage.
let pendingPhoto: File | undefined;
export function stageCommercePhoto(file: File) {
  pendingPhoto = file;
}
export function takeCommercePhoto(): File | undefined {
  const file = pendingPhoto;
  pendingPhoto = undefined;
  return file;
}
