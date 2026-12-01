// Area and unit names and labels: plain constants, safe in client components (lib/context.ts re-exports them).
export const AREAS = ["hostel", "mess", "transport", "library", "front_desk", "gate", "inventory", "facilities", "assets"] as const;
export type OpsArea = (typeof AREAS)[number];
export type UnitKind = "hostel" | "block" | "mess" | "library" | "route_group" | "gate" | "store" | "facility_zone" | "asset_store";
export type UnitRole = "head" | "staff" | "viewer";

export const AREA_LABEL: Record<OpsArea, string> = {
  hostel: "Hostels", mess: "Mess", transport: "Transport", library: "Library", front_desk: "Front desk", gate: "Gate",
  inventory: "Stores", facilities: "Facilities", assets: "Assets",
};
export const KIND_LABEL: Record<UnitKind, string> = {
  hostel: "Hostel", block: "Block", mess: "Mess", library: "Library", route_group: "Route group", gate: "Gate or desk",
  store: "Store", facility_zone: "Facility zone", asset_store: "Asset register",
};
export const KIND_AREA: Record<UnitKind, OpsArea> = {
  hostel: "hostel", block: "hostel", mess: "mess", library: "library", route_group: "transport", gate: "gate",
  store: "inventory", facility_zone: "facilities", asset_store: "assets",
};
export const KINDS = Object.keys(KIND_AREA) as UnitKind[];

