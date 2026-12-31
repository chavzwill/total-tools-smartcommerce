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

export type ProjectBrief = { task: string; goal: string; timing: string; budget: string; dimensions: string };
export const emptyProjectBrief: ProjectBrief = { task: "", goal: "Explore options", timing: "Flexible", budget: "", dimensions: "" };
export const PROJECT_BRIEF_KEY = "smartcommerce_opt_in_project_brief_v1";
const projectGoals = ["Explore options", "Buy", "Rent", "Repair", "Quote"] as const;
const projectTiming = ["Flexible", "Today", "This week", "Later"] as const;
export function normalizeProjectBrief(value: unknown): ProjectBrief | undefined {
  if (!value || typeof value !== "object") return;
  const data = value as Partial<ProjectBrief>;
  if (typeof data.task !== "string" || !data.task.trim()) return;
  const str = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
  return {
    task: str(data.task, 1200),
    goal: projectGoals.includes(data.goal as typeof projectGoals[number]) ? data.goal! : emptyProjectBrief.goal,
    timing: projectTiming.includes(data.timing as typeof projectTiming[number]) ? data.timing! : emptyProjectBrief.timing,
    budget: str(data.budget, 60),
    dimensions: str(data.dimensions, 250),
  };
}

/** Explicit customer-entered constraints. Never imply a budget, date or project measurement was verified. */
export function composeProjectPrompt(brief: ProjectBrief) {
  const task = brief.task.trim();
  if (!task) return "";
  return [
    task,
    brief.goal !== emptyProjectBrief.goal ? `Preferred path: ${brief.goal}` : "",
    brief.timing !== emptyProjectBrief.timing ? `Customer timing: ${brief.timing}` : "",
    brief.budget.trim() ? `Customer budget: JMD ${brief.budget.trim()}` : "",
    brief.dimensions.trim() ? `Customer-provided details: ${brief.dimensions.trim()}` : "",
  ].filter(Boolean).join("\n").slice(0, 2200);
}
