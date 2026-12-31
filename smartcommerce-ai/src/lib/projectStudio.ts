import { emptyProjectBrief, type ProjectBrief } from "./commerceIntent";

export type ProjectZone = "water" | "floor" | "power" | "workshop" | "custom";
export type StudioInputs = Record<string, string>;
export type StudioEstimate = { value: number; unit: string; label: string; basis: string; detail: string };

function positive(value: string | undefined, max: number, allowZero = false): number | undefined {
  if (typeof value !== "string" || !value.trim() || !/^\d+(\.\d+)?$/.test(value.trim())) return;
  const n = Number(value);
  if (!Number.isFinite(n) || n > max || (allowZero ? n < 0 : n <= 0)) return;
  return n;
}
const round = (n: number) => n < 0.01 ? 0 : Math.round((n + Number.EPSILON) * 100) / 100;
const format = (n: number) => new Intl.NumberFormat("en-JM", { maximumFractionDigits: 2 }).format(n);

export function estimateProject(zone: ProjectZone, inputs: StudioInputs): StudioEstimate | undefined {
  if (zone === "water") {
    const daily = positive(inputs.daily, 1_000_000);
    const days = positive(inputs.days, 365);
    if (daily === undefined || days === undefined) return;
    const value = round(daily * days);
    if (!value) return;
    return { value, unit:"L", label:"Planned storage volume", basis:`${format(daily)} L/day × ${format(days)} days`, detail:"Based only on your stated demand, not a tank or plumbing system recommendation." };
  }
  if (zone === "floor") {
    const length = positive(inputs.length, 1000);
    const width = positive(inputs.width, 1000);
    const waste = inputs.waste?.trim() ? positive(inputs.waste, 100, true) : 0;
    if (length === undefined || width === undefined || waste === undefined) return;
    const value=round(length * width * (1 + waste / 100));
    if (!value) return;
    return { value, unit:"m²", label:"Estimated material coverage", basis:`${format(length)} m × ${format(width)} m + ${format(waste)}% allowance`, detail:"Rectangular area only. Verify cuts, layout, pack sizes and coverage with the actual product." };
  }
  if (zone === "power") {
    const watts=positive(inputs.watts, 100_000_000);
    const hours=positive(inputs.hours, 8760);
    if (watts === undefined || hours === undefined) return;
    const value=round(watts * hours / 1000);
    if (!value) return;
    return { value, unit:"kWh", label:"Illustrative energy demand", basis:`${format(watts)} W × ${format(hours)} h ÷ 1,000`, detail:"Energy only; not battery, inverter or generator sizing. Confirm surge, losses and installation with a qualified professional." };
  }
}

export const zoneTasks: Record<ProjectZone,string> = {
  water:"Plan a water storage project", floor:"Plan a flooring project", power:"Explore backup power options",
  workshop:"Choose equipment or identify a repair", custom:""
};

export function studioBrief(zone: ProjectZone, brief: ProjectBrief, inputs: StudioInputs): ProjectBrief {
  const task=brief.task.trim() || zoneTasks[zone];
  const estimate=estimateProject(zone,inputs);
  const calculation=estimate ? `Customer estimate: ${format(estimate.value)} ${estimate.unit} (${estimate.basis}); verify suitability.` : "";
  return {...emptyProjectBrief, ...brief, task, dimensions:[calculation,brief.dimensions.trim()].filter(Boolean).join("\n").slice(0,250)};
}
