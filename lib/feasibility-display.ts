// Display only: once a plan is approved (or running), "Ready for approval" is out of date, so show "Approved".
// Real warnings such as Revalidation required or No feasible option are still shown. Feasibility rules are unchanged.
export function displayedFeasibility(state: string, approved: boolean) {
  return approved && state === "READY_FOR_APPROVAL" ? "APPROVED" : state;
}
