import { classifyReportedCategory, incidentCategories } from "../incident-taxonomy";

/**
 * When the AI classifier may run: the case is filed as "Other", or the description signals
 * a different category than the one recorded. Kept free of server imports so the browser can use it too.
 */
export type ClassifierTrigger = "UNCLASSIFIED" | "CONFLICT";

export type ClassifierCase = { category: string; description: string; shipmentStatus: string; customerImpact?: string | null; status: string };

export function classifierTrigger(incident: ClassifierCase): { trigger: ClassifierTrigger; ruleSignal: string } | null {
  if (incident.status === "RESOLVED") return null;
  const known = incidentCategories.includes(incident.category) && incident.category !== "Other";
  const ruleSignal = classifyReportedCategory(incident.description);
  if (!known) return { trigger: "UNCLASSIFIED", ruleSignal };
  if (ruleSignal !== "Other" && ruleSignal !== incident.category) return { trigger: "CONFLICT", ruleSignal };
  return null;
}
