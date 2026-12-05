export type GuideRole = "SME" | "LOGISTICS";
export type GuideStep = {
  title: string;
  text: string;
  target: string;
  related?: string;
  missing?: string;
  open?: "import" | "queue";
  sample?: boolean;
};

export const guideSampleEvent = "logiwise-guide-sample";
export type GuideSampleRequest = {
  role: GuideRole;
  signal: AbortSignal;
  respond: (result: { error?: string }) => void;
};

export const guideSteps: Record<GuideRole, GuideStep[]> = {
  SME: [
    { title: "Welcome to your seller workspace", target: "seller-overview", text: "LogiWise helps you spot shipping problems, protect customer delivery commitments and see what a shipping decision does to order contribution." },
    { title: "Import or select an order", target: "seller-import", open: "import", text: "Use Quick order or Sync demo store orders. Open Import files or load sample scenarios for Try a sample order, Upload order CSV or Upload quotation PDF. You can import an existing booking and review it without booking again." },
    { title: "Orders needing attention", target: "seller-queue", open: "queue", text: "The Business Priority Queue flags promise conflicts, financial risks and missing evidence. Choose Needs attention to filter the list. Select an order ID to open its brief." },
    { title: "Shipping verification and profitability", target: "seller-impact", sample: true, missing: "Select an order from the Business Priority Queue, or open the sample unbooked order.", text: "The brief shows readiness, source conflicts, the customer promise, estimated contribution and contribution margin. Missing costs stay unverified. You can continue without entering financial data." },
    { title: "Compare couriers", target: "seller-compare", related: "seller-comparison", sample: true, missing: "The comparison control appears inside an unbooked order’s Shipping Decision Brief. An existing booking shows its saved courier and quotations. Select an unbooked order, or use the sample below.", text: "From the queue, open an unbooked order. Choose Compare Couriers if it has no courier, or Compare Alternatives to keep the current choice while reviewing rates. Check Courier Comparison & Risks and the trade-off below it. An existing suitable booking needs no new comparison." },
    { title: "Review the corrective decision", target: "seller-recommendation", sample: true, missing: "Select an existing order or open the sample to locate its recommended decision.", text: "Read the detected issue, customer and business impact, verified alternatives and approval requirements. Reviewing the recommendation does not authorise a courier change or a booking." },
    { title: "Act and monitor", target: "seller-actions", related: "seller-communication", sample: true, missing: "Open an order to find its approval and follow-up controls.", text: "Use Review approvals and actions for supported corrections, holds, approvals or courier requests. Check tracking and Action history for outcomes. Approve a verified customer draft before opening WhatsApp or Gmail. You’re ready to manage your shipping decisions." },
  ],
  LOGISTICS: [
    { title: "Welcome to your operations workspace", target: "logistics-overview", text: "LogiWise helps operations teams prioritise delivery incidents and evaluate detailed, evidence-backed recovery plans." },
    { title: "Bring in incidents", target: "logistics-import", open: "import", text: "Use Sync demo incidents or Add single incident. Open Import files or load sample incidents for advanced recovery demos, CSV and PDF imports. Demo incidents and fleet data are synthetic." },
    { title: "Prioritise the incident queue", target: "logistics-queue", open: "queue", text: "High is urgent, Medium needs timely action, Low can be monitored, and Requires Review needs evidence. Select an Incident ID in the AI-Prioritised Incident Queue to see the reason and plan." },
    { title: "Read the incident assessment", target: "logistics-assessment", sample: true, missing: "Select a case from the queue or open the synthetic breakdown example.", text: "Read the issue, priority and reason, supporting evidence, affected shipment count, and customer or SLA impact. Missing evidence and unverified counts are flagged." },
    { title: "Review the detailed recovery plan", target: "logistics-plan", sample: true, missing: "The recovery strategy appears after a case and its operational evidence are loaded. If evidence is unavailable, use Retry or continue the tour.", text: "The recommended strategy follows the incident condition. A damage claim may need inspection and evidence, while a breakdown may need load transfer. Read the owner, targets and recovery sequence before acting." },
    { title: "Check drivers, routes and hubs", target: "logistics-resources", related: "logistics-feasibility", sample: true, missing: "This case has no visible driver, route or hub panel. Open the synthetic breakdown example for fleet checks, or continue if data is unavailable.", text: "For a breakdown, check the driver and vehicle, payload, duty time, transfer point, route and ETA. Hub cases show processing capacity when verified. Feasibility lists blockers, and the full resource comparison explains rejected candidates. Missing or stale evidence can block a recommendation." },
    { title: "Approve, execute and monitor", target: "logistics-actions", related: "logistics-communication", sample: true, missing: "Select a case with a recovery plan to locate approval, execution and monitoring.", text: "Use Review & Approve Recovery to reach execution. Verify each dependent action and record its result, then monitor the case and update the customer. Viewing a plan does not execute it. You’re ready to review and manage delivery incidents." },
  ],
};

type Topic = [title: string, description: string];
export const helpTopics: { category: string; topics: Topic[] }[] = [
  { category: "Getting Started", topics: [
    ["What is LogiWise?", "LogiWise brings shipping and incident evidence into one decision brief, with recommended actions and human approval for consequential steps."],
    ["SME vs Logistics", "Choose Seller for shipping promises, order contribution, quotations and tracking. Choose Logistics for incident priority, resources, recovery and outcomes. Use Switch Role to move between them."],
    ["Understanding the three stages", "Start with Import & Verify or Import / Sync. Select a record to review and plan. Open the third stage to approve, execute or monitor supported actions."],
    ["How demo mode works", "Store, carrier and fleet demos use synthetic records. Mock operations can record an outcome in LogiWise. A real-world operation requires confirmation from its authorised provider."],
  ] },
  { category: "SME User Guide", topics: [
    ["Import orders", "Use Quick order or Sync demo store orders above the queue. Import files or load sample scenarios offers CSV, quotation PDF and sample orders. An imported booking retains its recorded courier and booking state."],
    ["Verify shipping readiness", "Open the order and review Shipping Verification Result. Correct missing parcel or address details, resolve source conflicts, and refresh a quotation when the brief indicates it is needed."],
    ["Find courier comparison", "Open an unbooked order in Business Priority Queue. Use Compare Couriers if the courier is unselected, or Compare Alternatives if one is already selected. Courier Comparison & Risks appears in the same Shipping Decision Brief. Booked orders show their saved courier and quotations."],
    ["Understand contribution and margin", "Contribution is recorded revenue less documented direct costs. Contribution margin is contribution divided by recorded revenue. Missing costs can prevent either figure from being verified."],
    ["Customer promise trade-off", "Compare the documented commitment and today's estimated delivery with each option’s estimated contribution. A faster eligible service may protect the promise and reduce contribution."],
    ["Orders needing attention", "Use Needs attention in the Business Priority Queue to see flagged orders. Open an order to review why it is ranked and the suggested next action."],
    ["Corrective action approval", "Review the proposed action and its effects before using Review approvals and actions. Approving a service decision is separate from requesting a booking."],
    ["Booking and tracking", "Review an existing booking in the order brief or My Shipments. Check pending provider confirmation before retrying. The latest tracking event and saved courier follow-ups appear in the detail view."],
  ] },
  { category: "Logistics User Guide", topics: [
    ["Import incidents", "Use Sync demo incidents or Add single incident. Under Import files or load sample incidents you can preview CSV/PDF batches or load advanced synthetic cases."],
    ["Incident ranking", "Open an Incident ID in the AI-Prioritised Incident Queue. High, Medium and Low reflect documented impact and urgency. Requires Review indicates unresolved evidence."],
    ["Recovery planning", "Read the AI Incident Assessment, AI Recommended Recovery Plan, feasibility summary and Recovery action sequence in the selected case. The workflow depends on the incident condition."],
    ["Driver reassignment", "For a linked breakdown, check the eligible replacement, vehicle, payload, availability, duty time and transfer point. Verify load and capacity before approving the action."],
    ["Rerouting", "Review the current and proposed routes, stop sequence, travel time and ETA impact. Verify route and load constraints. Diagnostic or rejected candidates cannot be executed."],
    ["Missing parcel", "Check the latest confirmed scan, facility and assigned tracing team. Record trace findings and follow the investigation or claims path supported by the evidence."],
    ["Damaged parcel", "Attach relevant photos or records and document inspection. Use the supported claims review steps and record the authorised outcome."],
    ["Hub congestion", "Review the backlog, verified capacity and processing policy. Verify the proposed queue and record the supervisor or provider response before closing."],
    ["SLA escalation", "Review the recorded commitment, time remaining and applicable policy. Route the escalation to the documented owner when prerequisites are met."],
    ["Approval and monitoring", "Use Review & Approve Recovery to open the execution stage. Complete dependent steps in order, then check recorded outcomes, monitoring and Action history."],
  ] },
  { category: "Customer Communication", topics: [
    ["Generate a customer message", "Open Customer Response Draft on the order or incident and choose Generate or refresh draft. Check the proposed message against the recorded case evidence."],
    ["Edit and approve", "Confirm the recipient and edit the subject and message. Save the draft, verify the destination and approve it before external compose. Changes can require reapproval."],
    ["Open WhatsApp", "Add and verify a phone number in international format. After approval, choose Open in WhatsApp to open a prefilled message."],
    ["Open Gmail", "Add and verify the recipient email. After approval, choose Open in Gmail to open a prefilled compose window."],
    ["Understand send status", "Opened externally records that the compose window opened. Confirm sending in the external app. LogiWise does not have a delivery receipt from this flow."],
  ] },
  { category: "Troubleshooting", topics: [
    ["No records displayed", "Clear search, priority and status filters. If the queue is empty, load a demo or import records. If the workspace shows an error, retry loading before importing again."],
    ["Service unavailable", "Retry the failed request from the visible error. If it persists, ask your team to check the app connection and deployment logs."],
    ["Courier comparison unavailable", "Choose an unbooked order. Compare Couriers and Compare Alternatives appear inside its decision brief. Pending or existing bookings provide saved quotations and follow-up instead."],
    ["No eligible driver", "Check payload, availability, qualification, zone, duty time and freshness. Review failed constraints or escalate the uncovered load."],
    ["No feasible route", "Check the latest dispatch point, route data, payload and time window. Refresh or escalate if no supported route remains."],
    ["Missing evidence", "Open the findings list and record the requested parcel, quote, tracking or case evidence. Retry when an operational source is unavailable."],
    ["Action disabled", "Check whether a booking is pending, evidence is missing, approval is required or a prior step still needs completion."],
    ["Bedrock unavailable", "Review the persisted workspace analysis while the assistant is unavailable. Demo guidance can be deterministic. The assistant indicates the provider used for its answer."],
  ] },
];

export const helpTerms = {
  contribution: ["Contribution margin", "Estimated order contribution divided by recorded revenue. This is not audited net profit."],
  promise: ["Delivery promise risk", "The estimated delivery may conflict with the documented customer commitment."],
  review: ["Requires Review", "Evidence may be missing, stale or inconsistent. Verify the facts before making the decision."],
  driver: ["Feasible driver", "The candidate meets the supplied availability, payload, qualification and duty constraints."],
  recovery: ["Recovery plan", "A proposed operational response. Approval and confirmed execution are separate steps."],
  demo: ["Demo execution", "This records a simulated provider response. A real operation requires independent confirmation."],
} as const;
