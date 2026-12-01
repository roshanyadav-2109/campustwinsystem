import { unitsOf, type OpsCtx } from "@/lib/context";

// Front desk and gate (package D). Both work on units of kind "gate" (a reception desk is a gate unit). The front desk
// pages follow the "front_desk" module switch, the gate pages the "gate" one. Pure helpers: no database calls.
const hasGateUnits = (c: OpsCtx) => unitsOf(c, "gate").length > 0;
export const seesDesk = (c: OpsCtx) => c.modules.front_desk && (c.readAreas.includes("front_desk") || c.readAreas.includes("gate") || hasGateUnits(c));
export const seesGate = (c: OpsCtx) => c.modules.gate && (c.readAreas.includes("gate") || hasGateUnits(c));
