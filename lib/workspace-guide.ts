import { features, type WorkspaceRole, type WorkspaceView } from "./workspace-navigation";

export type GuideRole = WorkspaceRole;
export type GuideStep = {
  title: string;
  text: string;
  target: string;
  related?: string;
  view?: WorkspaceView;
  sample?: boolean;
  missing?: string;
};

export const guideExample = { SME: "promise-profit", LOGISTICS: "load-transfer" } as const;

export const guideSteps: Record<GuideRole, GuideStep[]> = {
  SME: [
    { title: "Your SME dashboard", target: "seller-overview", view: "overview", text: "The overview follows two stages: Before Booking and During Shipping. Delivery problems are flagged inside During Shipping. Priority orders explain why each order ranks first." },
    { title: "Find features easily", target: "nav-shipping-decisions", related: "explore-shipping-decisions", view: "overview", text: "Open Shipping Decisions to explore a feature, choose a matching saved order or try its example." },
    { title: "Try Promise vs Profit", target: "example-promise-profit", related: "seller-tradeoff", sample: true, text: "Try Example opens the RM7 contribution trade-off using one synthetic order. You can retry if loading fails." },
    { title: "Read the decision", target: "seller-tradeoff", related: "seller-recommendation", sample: true, text: "Read the commitment, ETA and financial impact. The verified faster example changes estimated contribution from RM27 to RM20 against a RM22 target. Read the recommended decision and its evidence." },
    { title: "Compare couriers", target: "feature-courier-comparison", related: "seller-compare", sample: true, text: "Use the Compare Couriers feature for service selection or to review alternatives. In an existing booking, check the saved courier and quotations." },
    { title: "Approve and monitor", target: "seller-actions", related: "seller-communication", sample: true, text: "Review required approvals before acting. Check Shipments & Tracking and Activity & History for recorded outcomes." },
  ],
  LOGISTICS: [
    { title: "Your operations dashboard", target: "logistics-overview", view: "overview", text: "See open incidents, high priorities, SLA risk and pending actions. Review urgent cases first." },
    { title: "Browse recovery methods", target: "nav-recovery-plans", view: "overview", text: "Recovery Plans groups the recovery options by method, such as driver reassignment, rerouting or rescheduling. Each card shows which incident types use it; open a matching case or a synthetic example." },
    { title: "Try Load transfer & split", target: "example-load-transfer", related: "logistics-plan", sample: true, text: "Try Example opens a synthetic vehicle breakdown whose load must be transferred, with its linked evidence. You can retry the example or the operational evidence if it fails to load." },
    { title: "Understand the recovery strategy", target: "logistics-plan", related: "logistics-assessment", sample: true, text: "Each recovery option for this category and root cause is checked individually. Select one to expand its actions, feasibility, approval requirements and the Approve, Reject, Replan and Hold / Escalate controls." },
    { title: "Review specific resources", target: "logistics-resources", related: "logistics-feasibility", sample: true, text: "Review the feasibility checklist (Eligible, Ineligible or Requires Verification), the driver and route comparison and why other candidates were rejected. Eligibility depends on current evidence." },
    { title: "Approve and monitor", target: "logistics-actions", related: "logistics-communication", sample: true, text: "Approve selected plan inside the chosen option; the server re-checks feasibility and approval never starts work. Reject records a reason and keeps the incident open; Replan creates a new plan version and keeps executed steps. Each execution step is revalidated and blocked if the approved resource is no longer eligible." },
  ],
};

type Topic = [title: string, description: string, feature?: string];
export const helpTopics: { category: string; topics: Topic[] }[] = [
  { category: "Getting Started", topics: [
    ["Choose your role", "Choose SME for orders, delivery commitments and contribution. Choose Logistics for incident priority, fleet evidence and recovery. Click the role button at the top right to return to role selection."],
    ["Explore Features and Recovery Methods", "Open Shipping Decisions or Recovery Plans from the menu. Choose order or View cases lets you select a matching record. Try Example creates or reuses one matching synthetic record."],
    ["Understand demo mode", "Demo sources use synthetic records. An approved demo operation records a simulated result in LogiWise. A live operation requires a configured authorised provider and provider confirmation."],
  ] },
  { category: "SME", topics: [
    ["Import existing orders", "Open Orders & Attention. Use Add / Import to add a quick order, sync existing demo orders or preview an order CSV or quotation PDF before importing. Existing booking evidence stays with the order."],
    ["Orders needing attention", "Use Needs Attention, Promise Risk, Profit Risk or Requires Review in Orders & Attention. Select an order to review its decision and documented risks."],
    ...features.filter(({ role }) => role === "SME").map(({ label, description, id }): Topic => [label, description, id]),
    ["Booking and tracking", "Open Shipments & Tracking to review bookings, provider confirmation, tracking exceptions and request history. Investigate pending confirmations before requesting any new action."],
  ] },
  { category: "Logistics", topics: [
    ["Incident Queue and batch analysis", "Open Incident Queue, review priority and suggested strategy, or add a single incident. Preview CSV or PDF batches before importing."],
    ...features.filter(({ role }) => role === "LOGISTICS").map(({ label, description, id }): Topic => [label, description, id]),
    ["Human approval and monitoring", "Review, Accept & Approve opens the decision stage. Accept freezes the selected resources as a plan version, Approve re-checks them, and each step is revalidated before it runs. Priority is a weighted score (SLA 30, disruption 25, shipments 25, urgency 20) recalculated on new evidence; it never undoes approved or executed actions."],
  ] },
  { category: "Customer Communication", topics: [
    ["Generate and approve a customer draft", "Open the relevant Customer Response Draft, generate or refresh it, then check the case facts. Save and verify the recipient before approving."],
    ["WhatsApp, Gmail and copy", "Verify the phone in international format or the recipient email. Use Copy or open the prefilled WhatsApp or Gmail composer. Opened externally records the compose action. Check the external app for sending and delivery."],
  ] },
  { category: "Troubleshooting", topics: [
    ["No records or no matches", "Clear search and filters first. If no records exist, import an existing record or use Try Example. An error alert separately indicates a failed request."],
    ["Service unavailable or demo data loading error", "Use the retry control on the failed request. If retry keeps failing, check the deployment logs and configured database connection."],
    ["Missing quote evidence", "Open Shipping Verification, correct the recorded inputs or add a current quotation. Booked orders retain the saved service and supported follow-up options.", "shipping-verification"],
    ["No eligible driver or feasible route", "Review failed capacity, duty, availability, freshness and route constraints. Escalate uncovered shipments when no full recovery is supported.", "escalation"],
    ["Approval disabled", "Confirm booking or execution state, verify the required evidence, and check for an unfinished dependency."],
    ["Bedrock unavailable", "Use the saved Decision Brief or Recovery Plan. The assistant labels its provider and can show deterministic demo guidance when configured."],
  ] },
];

export const helpTerms = {
  contribution: ["Contribution margin", "Estimated order contribution divided by recorded revenue. This is not audited net profit."],
  promise: ["Delivery promise risk", "The estimated delivery may conflict with the documented customer commitment."],
  review: ["Requires Review", "Evidence may be missing, stale or inconsistent. Verify the facts before making the decision."],
  driver: ["Feasible driver", "The candidate meets the supplied availability, payload, qualification and duty constraints."],
  recovery: ["Recovery plan", "A proposed operational response. Readiness is a rule score from the checks. AI Confidence is a second AI model comparing the recommended option with the records. Approval and confirmed execution are separate steps."],
  demo: ["Demo execution", "This records a simulated provider response. A real operation requires independent confirmation."],
} as const;
