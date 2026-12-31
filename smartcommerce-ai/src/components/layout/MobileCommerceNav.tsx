import { Home, HardHat, ShoppingBag, ShoppingCart, Wrench } from "lucide-react";
import { VoiceTrigger } from "../voice/VoiceExperience";
import { voiceAllowedPath } from "../../lib/voiceCommands";
import { storefrontRouteEnabled } from "../../lib/storefrontServices";
import React, { useEffect, useState } from "react";
import { getRoute, go, routeHref } from "../../lib/router";
import {
  SHOPPING_BRANCH_CHANGED_EVENT,
  branchAwareHref,
  getShoppingBranch,
  type ShoppingBranch,
} from "../../lib/shoppingBranch";

const items = [
  ["Home", "/", Home],
  ["Shop", "/products", ShoppingBag],
  ["Rent", "/rentals", HardHat],
  ["Repair", "/repairs", Wrench],
  ["Cart", "/cart", ShoppingCart],
] as const;

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/products") {
    return path === "/products" || path === "/equipment" || path === "/parts" || path.startsWith("/product/") || path.startsWith("/category/") || path.startsWith("/search");
  }
  return path.startsWith(href);
}

function contextualHref(href: string, branch: ShoppingBranch) {
  if (href !== "/products" && href !== "/rentals") return href;
  return branchAwareHref(href, branch);
}

export default function MobileCommerceNav() {
  const visibleItems=items.filter(([,href])=>storefrontRouteEnabled(href));
  const [path, setPath] = useState(() => getRoute().path);
  const [branch, setBranch] = useState<ShoppingBranch>(() => getShoppingBranch());

  useEffect(() => {
    const sync = () => setPath(getRoute().path);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    const syncBranch = () => setBranch(getShoppingBranch());
    window.addEventListener(SHOPPING_BRANCH_CHANGED_EVENT, syncBranch);
    return () => window.removeEventListener(SHOPPING_BRANCH_CHANGED_EVENT, syncBranch);
  }, []);

  return (
    <nav className="sc-mobile-commerce-nav" aria-label="Mobile commerce navigation" style={{"--sc-mobile-nav-count":visibleItems.length+(voiceAllowedPath(path)?1:0)} as React.CSSProperties}>
      {visibleItems.map(([label, href, Icon], index) => {
        const active = isActive(path, href);
        const destination = contextualHref(href, branch);
        return (
          <React.Fragment key={label}>{index===Math.ceil(visibleItems.length/2)&&<VoiceTrigger variant="mobile"/>}<a
            href={routeHref(destination)}
            key={label}
            className={active ? "is-active" : ""}
            aria-current={active ? "page" : undefined}
            onClick={(event) => {
              event.preventDefault();
              go(destination);
            }}
          >
            <Icon size={22} aria-hidden="true" />
            <span>{label}</span>
          </a></React.Fragment>
        );
      })}
    </nav>
  );
}
