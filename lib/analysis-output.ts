export type VerificationStatus = "VERIFIED" | "NEEDS_CLARIFICATION" | "REQUIRES_REVIEW";

export type AnalysisMeta<Type extends string> = {
  id: string;
  type: Type;
  provider: "deterministic";
  source: string;
  sourceTimestamp: string | null;
  analysedAt: string;
  verification: VerificationStatus;
};

export type CourierSuitability = "VERIFIED" | "INELIGIBLE" | "UNCERTAIN";

export type ShippingProblem = {
  code: string;
  title: string;
  evidence: string;
  severity: "REVIEW" | "BLOCKING" | "ADVISORY";
  customerImpact: string;
  financialImpact: string | null;
  correction: string;
};

export function courierRank<T extends { code: string; cost: number; days: number; suitability: CourierSuitability }>(options: T[]) {
  return [...options].sort((left, right) => {
    const rank = { VERIFIED: 0, UNCERTAIN: 1, INELIGIBLE: 2 };
    return rank[left.suitability] - rank[right.suitability] || left.cost - right.cost
      || left.days - right.days || left.code.localeCompare(right.code);
  });
}
