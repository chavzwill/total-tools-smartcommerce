export const hasConfiguredCommerceProvider = () => Boolean(import.meta.env.VITE_SMARTCOMMERCE_BUSINESS_ID && import.meta.env.VITE_SMARTCOMMERCE_PROVIDER_ID);

export const getCommerceDataMode = () => hasConfiguredCommerceProvider() ? "connected" as const : "preview" as const;

// Opt-in rollout only after provider V1 contract certification.
export const indexedEquipmentEnabled=()=>indexedCatalogueEnabled()&&import.meta.env.VITE_SMARTCOMMERCE_EQUIPMENT_V1==="1";
export const indexedCatalogueEnabled=()=>hasConfiguredCommerceProvider()&&import.meta.env.VITE_SMARTCOMMERCE_INDEXED_CATALOGUE_V1==="1";
