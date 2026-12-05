import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base = process.env.LOGIWISE_TEST_URL || "http://127.0.0.1:3124";
const run = Date.now().toString(36).toUpperCase();

async function api(path, method = "GET", body, expected = 200) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
  return data;
}

const action = (id, name, value, status = 200, approved = true, fields) =>
  api(`/api/orders/${id}`, "PATCH", { action: name, value, approved, fields }, status);
const recovery = (id, name, value, status = 200, approved = true) =>
  api(`/api/incidents/${id}`, "PATCH", { action: name, value, approved }, status);

for (const role of ["sme", "logistics", "admin"]) {
  assert.equal((await fetch(`${base}/?role=${role}`)).status, 200);
}
const initialRequests = await Promise.all([api("/api/orders"), api("/api/orders"), api("/api/bootstrap?role=logistics")]);
assert.equal(initialRequests[2].organisations.filter(({ type }) => type === "SME").length, 1);
assert.equal(initialRequests[2].organisations.filter(({ type }) => type === "LOGISTICS").length, 1);
const sync = await api("/api/orders", "POST", { source: "DEMO_API" }, 201);
assert.equal(sync.imported, 7, "Use a fresh acceptance-test database.");
assert.equal((await api("/api/orders", "POST", { source: "DEMO_API" })).imported, 0);
const orders = await api("/api/orders");
const conflict = orders.find(({ orderNumber }) => orderNumber === "HM-3001");
assert(conflict.exceptions.some(({ code }) => code === "DEADLINE_CONFLICT"));
assert.equal(conflict.courier, "Demo Parcel");
const options = await action(conflict.id, "COMPARE");
assert(options.options.find(({ quote }) => quote.code === "PARCEL_STANDARD").issues.some(({ code }) => code === "DEADLINE_CONFLICT"));
await action(conflict.id, "SELECT_SERVICE", "PARCEL_EXPRESS", 409, false);
await action(conflict.id, "SELECT_SERVICE", "PARCEL_EXPRESS", 409);
const proposed = await action(conflict.id, "PROPOSE_DECISION", "PARCEL_EXPRESS", 200, false);
const corrected = await action(conflict.id, "APPROVE_DECISION", proposed.order.decisions.find(({ state }) => state === "PENDING_APPROVAL").id);
assert.equal(corrected.order.readiness, "READY_FOR_DISPATCH_REVIEW");
await action(conflict.id, "APPROVE_READINESS");

const orderNumber = `ACCEPT-${run}`;
const fields = { orderNumber, destination: "Ipoh", postcode: "30000", weightKg: "2", lengthCm: "30", widthCm: "20", heightCm: "15", parcelCategory: "General goods" };
const manual = await api("/api/orders", "POST", { source: "MANUAL", rows: [fields] }, 201);
assert.equal(manual.imported, 1);
const unselected = (await api("/api/orders")).find((item) => item.orderNumber === orderNumber);
assert.equal(unselected.courier, null);
await action(unselected.id, "COMPARE");
await action(unselected.id, "SELECT_SERVICE", "PARCEL_STANDARD");
await action(unselected.id, "HOLD");
await action(unselected.id, "BOOK", undefined, 409);
await action(unselected.id, "RELEASE");
const booking = await action(unselected.id, "BOOK");
assert.equal(booking.order.bookingState, "BOOKING_PENDING");
assert.equal(booking.order.requests[0].status, "DEMO_REQUESTED");
const bookingCheck = await action(unselected.id, "CHECK_BOOKING", undefined, 200, false);
assert(bookingCheck.order.actions.some(({ action, detail }) => action === "CHECK_BOOKING" && detail.includes("No courier confirmation")));
assert.equal(bookingCheck.order.requests.length, 1);
await action(unselected.id, "BOOK", undefined, 409);
const handover = orders.find(({ bookingState }) => bookingState === "HANDED_OVER");
await action(handover.id, "SELECT_SERVICE", "PARCEL_EXPRESS", 409);

const incomplete = orders.find(({ orderNumber }) => orderNumber === "HM-3003");
assert.equal(incomplete.readiness, "REQUIRES_REVIEW");
await action(incomplete.id, "APPROVE_READINESS", undefined, 409);
const csv = { source: "CSV", rows: [fields, { ...fields, orderNumber: "" }, { ...fields, orderNumber: `CSV-${run}` }] };
const preview = await api("/api/orders", "POST", { ...csv, preview: true });
assert.deepEqual(preview.rows.map(({ status }) => status), ["DUPLICATE", "INVALID", "READY_TO_IMPORT"]);
assert.equal((await api("/api/orders")).length, 8);
assert.equal((await api("/api/orders", "POST", csv, 201)).imported, 1);

const incident = { incidentNumber: `CASE-${run}`, trackingId: `ACCEPT-ST-${run}`, category: "Other", description: "Damaged item with a crushed carton reported by the depot.", shipmentStatus: "Held", evidenceNote: "Inspection report supplied.", slaHours: 6 };
const created = await api("/api/incidents", "POST", incident, 201);
const caseId = created.incidents[0].id;
await recovery(caseId, "ASSIGN", "Farah Hassan");
await recovery(caseId, "STATUS", "IN_PROGRESS", 200, false);
await recovery(caseId, "APPROVE_PLAN", "Reviewed damage evidence.");
await recovery(caseId, "REVIEW_EVIDENCE", "Inspection report examined.");
await recovery(caseId, "REVIEW_CLAIM", "Eligibility for a demo claims review recorded.");
await recovery(caseId, "DRAFT_MESSAGE", "We are reviewing the reported damage.", 200, false);
await recovery(caseId, "APPROVE_MESSAGE", "We are reviewing the reported damage.");
await recovery(caseId, "CLAIM_OUTCOME", "Referred to the demo claims team.");
await recovery(caseId, "RESOLVE", "Claims team accepted the demo referral.");
const batch = { rows: [incident, { ...incident, trackingId: "" }, { ...incident, incidentNumber: "", trackingId: "" }, { ...incident, incidentNumber: "", trackingId: `BATCH-ST-${run}`, category: "Missing parcel" }] };
const batchPreview = await api("/api/incidents", "POST", { ...batch, preview: true });
assert.deepEqual(batchPreview.rows.map(({ status }) => status), ["DUPLICATE", "DUPLICATE", "INVALID", "READY_TO_IMPORT"]);
assert.equal((await api("/api/incidents", "POST", batch, 201)).imported, 1);
const syncIncidents = await api("/api/incidents", "POST", { source: "DEMO_API" }, 201);
assert.equal(syncIncidents.imported, 3);
const logistics = await api("/api/bootstrap?role=logistics");
assert.equal(logistics.orderSummary.total, 0);
assert(!logistics.incidents.some(({ trackingId }) => trackingId === orderNumber));
const saved = logistics.incidents.find(({ id }) => id === caseId);
assert.equal(saved.category, "Damaged item");
assert.equal(saved.priority, "HIGH");
assert.equal(saved.assignedStaff, "Farah Hassan");
assert.equal(saved.status, "RESOLVED");
assert.equal(saved.communications[0].deliveryState, "NOT_SENT");
assert(saved.evidences.some(({ note }) => note === "Inspection report supplied."));

const breakdown = logistics.incidents.find(({ category }) => category === "Vehicle breakdown");
const fleet = await api(`/api/fleet?case=${breakdown.id}`);
assert.equal(fleet.shipments.length, 2);
assert.equal(fleet.requiredKg, 32);
await recovery(breakdown.id, "REASSIGN_DRIVER", "ST-DR-12", 409);
await recovery(breakdown.id, "APPROVE_PLAN", "Dispatcher approved investigation.");
await recovery(breakdown.id, "IDENTIFY_LOAD", "Two shipments verified on ST-VAN-07.");
await recovery(breakdown.id, "CHECK_CAPACITY", "Checked remaining payload and route zone.");
await recovery(breakdown.id, "REASSIGN_DRIVER", "ST-DR-12", 400, false);
await recovery(breakdown.id, "REASSIGN_DRIVER", "ST-DR-15", 409);
assert((await api(`/api/fleet?case=${breakdown.id}`)).shipments.every(({ driverId }) => !driverId));
await recovery(breakdown.id, "REASSIGN_DRIVER", "ST-DR-12");
await recovery(breakdown.id, "REROUTE", "ST-RTE-11");
await recovery(breakdown.id, "UPDATE_ETA", "RECALCULATE");
const recovered = await api(`/api/fleet?case=${breakdown.id}`);
assert(recovered.shipments.every(({ driverId, estimatedArrival }) => driverId === "ST-DR-12" && estimatedArrival));
const admin = await api("/api/bootstrap?role=admin");
assert.equal(admin.orderSummary.total, 9);
assert(admin.audits.some(({ action, outcome }) => action === "REASSIGN_DRIVER" && outcome === "SIMULATED_FAILURE"));
const refreshed = admin.incidents.find(({ id }) => id === breakdown.id);
assert(refreshed.actions.some(({ actionType }) => actionType === "REASSIGN_DRIVER_FAILED"));
assert(refreshed.actions.some(({ actionType }) => actionType === "REASSIGN_DRIVER"));
assert.equal((await api("/api/orders")).find(({ id }) => id === booking.order.id).bookingState, "BOOKING_PENDING");

assert.equal((await api("/api/orders", "POST", { source: "BUSINESS_DEMO" }, 201)).imported, 4);
const businessOrders = (await api("/api/orders")).filter(({ orderNumber }) => orderNumber.startsWith("HM-PROMISE"));
const [existingCourier, noCourier, missingCosts, changes] = businessOrders.sort((a, b) => a.orderNumber.localeCompare(b.orderNumber));
assert.equal(existingCourier.businessAssessment.promise.status, "CONFLICT");
assert.equal(existingCourier.businessAssessment.financial.contribution, 2500);
assert(existingCourier.businessAssessment.fasterReducesContribution);
const tradeOff = await action(existingCourier.id, "COMPARE", undefined, 200, false);
const faster = tradeOff.options.find(({ quote }) => quote.code === "PARCEL_EXPRESS");
assert.equal(faster.business.promise.status, "COMPATIBLE");
assert.equal(faster.business.financial.contribution, 1700);
const pending = async (id, option) => (await action(id, "PROPOSE_DECISION", option, 200, false)).order.decisions.find(({ state }) => state === "PENDING_APPROVAL").id;
const firstDecision = await pending(existingCourier.id, "PARCEL_EXPRESS");
await action(existingCourier.id, "APPROVE_DECISION", firstDecision, 409, false);
const upgraded = await action(existingCourier.id, "APPROVE_DECISION", firstDecision);
assert.equal(upgraded.order.businessAssessment.financial.contribution, 1700);
assert.equal(upgraded.order.bookingState, "COURIER_SELECTED");
assert.equal(upgraded.order.requests.length, 0);
assert(upgraded.order.decisions.some(({ id, state }) => id === firstDecision && state === "CONFIRMED"));

assert.equal(noCourier.courier, null);
const comparison = await action(noCourier.id, "COMPARE", undefined, 200, false);
assert(comparison.options.every(({ business }) => business.financial.contribution !== null));
await action(noCourier.id, "APPROVE_DECISION", await pending(noCourier.id, "PARCEL_STANDARD"));
assert.equal(missingCosts.businessAssessment.financial.contribution, null);
assert.equal(missingCosts.readiness, "READY_FOR_DISPATCH_REVIEW");
await action(missingCosts.id, "APPROVE_READINESS");
const draft = await action(existingCourier.id, "DRAFT_CUSTOMER", undefined, 200, false);
assert(draft.order.customerDraft.includes(existingCourier.orderNumber));
await action(existingCourier.id, "SAVE_DRAFT", "Edited and saved locally.", 200, false);

const oldDecision = await pending(changes.id, "KEEP_SERVICE");
await action(changes.id, "APPROVE_DECISION", oldDecision);
const outdated = await pending(changes.id, "KEEP_SERVICE");
await action(changes.id, "REVISE_COMMITMENT", "2099-01-01", 409);
const revision = await action(changes.id, "REQUEST_COMMITMENT", "Request authorised date from the marketplace.", 200, false);
assert.equal(revision.order.business.promisedBy, changes.business.promisedBy);
const refreshedQuote = await action(changes.id, "SIMULATE_QUOTE_CHANGE", undefined, 200, false);
assert(refreshedQuote.order.financialReview);
assert.equal(refreshedQuote.order.businessAssessment.financial.contribution, 2200);
assert(refreshedQuote.order.businessAssessment.financial.belowThreshold);
await action(changes.id, "APPROVE_DECISION", outdated, 409);
await action(changes.id, "BOOK", undefined, 409);
const newProposal = await action(changes.id, "PROPOSE_DECISION", "KEEP_SERVICE", 200, false);
const newDecision = newProposal.order.decisions.find(({ state }) => state === "PENDING_APPROVAL");
assert.equal(newDecision.evidence.previousCost, 1000);
assert.equal(newDecision.evidence.nextCost, 1300);
const newlyApproved = await action(changes.id, "APPROVE_DECISION", newDecision.id);
assert.equal(newlyApproved.order.financialReview, false);
assert.equal(newlyApproved.order.requests.length, 0);
const finalOrders = await api("/api/orders");
assert.equal(finalOrders.find(({ id }) => id === existingCourier.id).customerDraft, "Edited and saved locally.");
assert(finalOrders.find(({ id }) => id === changes.id).decisions.some(({ id, state }) => id === oldDecision && state === "REQUIRES_REVIEW"));
const afterV2 = await api("/api/bootstrap?role=logistics");
assert.equal(afterV2.orderSummary.total, 0);
assert(!JSON.stringify(afterV2).includes("HM-PROMISE"));
assert(!JSON.stringify(afterV2).includes("businessAssessment"));
assert(afterV2.incidents.some(({ id }) => id === breakdown.id));
const v2Audit = await api("/api/bootstrap?role=admin");
assert(v2Audit.audits.some(({ action, outcome }) => action === "SIMULATE_QUOTE_CHANGE" && outcome === "SUCCESS"));
assert(v2Audit.approvals.some(({ action, entityId }) => action === "APPROVE_DECISION" && entityId === changes.id));
assert.equal((await api("/api/orders", "POST", { source: "RISK_DEMO" }, 201)).imported, 6);
const risk = (await api("/api/orders")).find(({ orderNumber }) => orderNumber === "HM-RISK-EXPIRED");
assert(risk.exceptions.some(({ code }) => code === "SOURCE_RELIABILITY"));
await action(risk.id, "APPROVE_READINESS", undefined, 409);
assert.equal((await action(risk.id, "REFRESH_QUOTE", undefined, 200, false)).order.readiness, "READY_FOR_DISPATCH_REVIEW");
const conflictingQuote = (await api("/api/orders")).find(({ orderNumber }) => orderNumber === "HM-RISK-TOTAL");
assert(conflictingQuote.exceptions.some(({ code }) => code === "CHARGE_DISCREPANCY"));
await action(conflictingQuote.id, "APPROVE_READINESS", undefined, 409);

const samples = await api("/api/incidents", "POST", { source: "PLAYBOOK_DEMO" }, 201);
assert.equal(samples.imported, 7);
const queue = (await api("/api/bootstrap?role=logistics")).incidents;
const find = (number) => queue.find(({ incidentNumber }) => incidentNumber === number).id;
const delayCase = find("ST-SAMPLE-DELAY");
await recovery(delayCase, "APPROVE_PLAN", "Verified route disruption.");
const tracked = await recovery(delayCase, "REFRESH_TRACKING", "REFRESH");
assert(tracked.actions.some(({ details }) => details.includes("Road closure")));
await recovery(delayCase, "REVIEW_TRACKING", "Confirmed synthetic source timestamp and disruption.");
const delayFleet = await api(`/api/fleet?case=${delayCase}`);
assert(delayFleet.capabilities.includes("route"));
assert(!delayFleet.capabilities.includes("driver"));
await recovery(delayCase, "REASSIGN_DRIVER", "ST-DR-12", 409);
await recovery(delayCase, "REROUTE", "ST-RTE-11");
await recovery(delayCase, "UPDATE_ETA", "RECALCULATE");
const missingCase = find("ST-SAMPLE-TRACE");
await recovery(missingCase, "APPROVE_PLAN", "Trace verified scan records.");
await recovery(missingCase, "TRACE_PARCEL", "No destination scan recorded.");
const proof = await recovery(missingCase, "CHECK_POD", "REFRESH");
assert(proof.actions.some(({ details }) => details.includes("Parcel loss is unverified.")));
await recovery(missingCase, "CHECK_LAST_SCAN", "Subang hub transfer scan checked.");
await recovery(missingCase, "START_INVESTIGATION", "Investigator to trace the next handover.");
await recovery(missingCase, "REASSIGN_DRIVER", "ST-DR-12", 409);

const noDriver = find("ST-SAMPLE-CAPACITY");
await recovery(noDriver, "APPROVE_PLAN", "Validate this 170 kg load before assigning.");
await recovery(noDriver, "IDENTIFY_LOAD", "Verified a 170 kg shipment.");
await recovery(noDriver, "CHECK_CAPACITY", "No candidate vehicle is large enough.");
assert(!(await api(`/api/fleet?case=${noDriver}`)).capabilities.includes("driver"));
await recovery(noDriver, "REASSIGN_DRIVER", "ST-DR-12", 409);
assert.equal((await recovery(noDriver, "ESCALATE", "No suitable demo replacement.")).status, "ESCALATED");
const available = await api(`/api/fleet?case=${find("ST-SAMPLE-DRIVER")}`);
assert(available.capabilities.includes("driver"));
assert.equal(available.shipments.length, 1);

const failedCase = find("ST-INC-RED-09");
await recovery(failedCase, "APPROVE_PLAN", "Review the failed attempt.");
await recovery(failedCase, "VERIFY_ADDRESS", "Recipient availability confirmed in demo.");
await recovery(failedCase, "REVIEW_RECOVERY", "One attempt remains in demo provider record.");
await recovery(failedCase, "SCHEDULE_REDELIVERY", "Book synthetic next-day attempt.", 400, false);
assert.equal((await recovery(failedCase, "SCHEDULE_REDELIVERY", "Next-day attempt with recipient present.")).shipmentStatus, "Redelivery scheduled (demo)");
await recovery(failedCase, "ARRANGE_PICKUP", "Do not schedule a second option.", 409);
const wrong = find("ST-INC-ADR-51");
await recovery(wrong, "APPROVE_PLAN", "Verify postal details.");
await recovery(wrong, "VERIFY_ADDRESS", "Updated instructions checked against source.");
assert.equal((await recovery(wrong, "REQUEST_CORRECTION", "Correct postcode to 40100.")).shipmentStatus, "Address correction recorded (demo)");
const returned = find("ST-SAMPLE-RETURN");
await recovery(returned, "APPROVE_PLAN", "Review documented refusal.");
await recovery(returned, "CONFIRM_RETURN_REASON", "Recipient refused delivery in source.");
await recovery(returned, "REVIEW_RETURN", "Approved merchant return instruction.");
assert.equal((await recovery(returned, "ARRANGE_RETURN", "Return to original merchant depot.")).shipmentStatus, "Return scheduled (demo)");
const review = find("ST-SAMPLE-REVIEW");
await recovery(review, "APPROVE_PLAN", "Evidence incomplete.", 409);
await recovery(review, "REQUEST_INFORMATION", "Request missing dispatch record.");
await recovery(review, "ASSIGN", "Aina Rahman");
await recovery(review, "EDIT_CASE", JSON.stringify({ description: "Updated dispatch note still requires classification.", shipmentStatus: "Unknown", slaHours: null }));
assert.equal((await recovery(caseId, "REOPEN", "New inspection evidence received.")).status, "OPEN");
const evidence = new FormData();
const pdfBytes = "%PDF-1.4\n% Synthetic fixture";
evidence.set("file", new Blob([pdfBytes], { type: "application/pdf" }), "demo-evidence.pdf");
const upload = await fetch(`${base}/api/incidents/${caseId}/evidence`, { method: "POST", body: evidence });
assert.equal(upload.status, 201);
const file = await upload.json();
const download = await fetch(`${base}/api/incidents/${caseId}/evidence?file=${file.id}`);
assert.equal(download.status, 200);
assert.equal(await download.text(), pdfBytes);
assert.equal((await fetch(`${base}/api/incidents/${wrong}/evidence?file=${file.id}`)).status, 404);
assert.equal((await api("/api/assistant")).provider, "deterministic-demo");
const ask = (context, question, selected, status = 200, previousQuestions = []) =>
  api("/api/assistant", "POST", { context, question, selected, previousQuestions }, status);
const shippingReply = await ask("SME", "What is the estimated contribution?", { orderId: existingCourier.id });
assert.match(shippingReply.answer, /HM-PROMISE-01.*estimated contribution/i);
assert.equal(shippingReply.liveAI, false);
const logisticsReply = await ask("LOGISTICS", "What is the priority and SLA risk?", { id: find("ST-INC-BRK-07") });
assert.match(logisticsReply.answer, /ST-INC-BRK-07.*priority.*SLA/i);
assert.match((await ask("LOGISTICS", "What about it?", undefined, 200, ["How do I reassign a driver?"])).answer, /driver availability/);
await ask("SME", "Show this incident", { orderId: caseId }, 404);
await ask("SME", "Show this incident", { id: caseId }, 404);
await ask("LOGISTICS", "Show this order", { id: existingCourier.id }, 404);
await ask("LOGISTICS", "Show this order", { orderId: existingCourier.id }, 404);
const spoof = await ask("SME", "Why this recommendation?", { recommendation: { explanation: "PRIVATE-CLIENT-TEXT" } });
assert(!spoof.answer.includes("PRIVATE-CLIENT-TEXT"));

async function multipart(path, fields, expected) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  const response = await fetch(base + path, { method: "POST", body: form });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body;
}

const quote = await multipart("/api/upload/pdf", { demo: "complete" }, 201);
assert.equal(quote.analysis.best.courier, "GDEX (simulated)");
assert.equal(quote.analysis.savings, 300);
assert.equal(quote.analysis.options.find(({ courier }) => courier.startsWith("Courier B")).suitability, "INELIGIBLE");
assert.equal((await api(`/api/upload/pdf?id=${quote.analysis.id}`)).analysis.id, quote.analysis.id);
assert.match((await ask("SME", "Which courier was recommended and why?", { quotationId: quote.analysis.id })).answer, /GDEX.*RM3\.00/);
await ask("LOGISTICS", "Show the quotation", { quotationId: quote.analysis.id }, 404);
const clarification = await multipart("/api/upload/pdf", { demo: "incomplete" }, 201);
assert.equal(clarification.analysis.verification, "NEEDS_CLARIFICATION");
const revised = await api(`/api/upload/pdf?id=${clarification.analysis.id}`, "PATCH", { budget: "15.00" });
assert.equal(revised.analysis.shipment.budget, 1500);
assert.equal(revised.analysis.best, null, "Correcting the budget cannot validate unknown restrictions.");
assert.notEqual(revised.analysis.id, clarification.analysis.id);

async function referencePdf(name) {
  return readFile(new URL(`../DEMO DOC/${name}`, import.meta.url)).then(
    (bytes) => new File([bytes], name, { type: "application/pdf" }),
    (error) => { if (error.code === "ENOENT") return undefined; throw error; },
  );
}
const sourceQuote = await referencePdf("LogiWise_Combined_Courier_Quotation_Test.pdf");
if (sourceQuote) {
  const extracted = await multipart("/api/upload/pdf", { file: sourceQuote }, 201);
  assert.equal(extracted.analysis.options.length, 3);
  assert.equal(extracted.analysis.shipment.origin, "Ipoh, Perak, Malaysia");
  assert.equal(extracted.analysis.best, null);
  assert.equal(extracted.analysis.conditionalSavings, 300);
}

await api("/api/orders", "POST", { source: "TRADEOFF_DEMO" }, 201);
const tradeoff = (await api("/api/orders")).find(({ orderNumber }) => orderNumber === "HM-TRADEOFF-27");
assert.equal(tradeoff.analysis.business.financial.contribution, 2700);
assert.equal(tradeoff.analysis.best.business.financial.contribution, 2000);
assert(tradeoff.analysis.problems.some(({ code, financialImpact }) => code === "UPGRADE_COST" && financialImpact.includes("7.00")));
assert.match((await ask("SME", "How will this affect contribution?", { orderId: tradeoff.id })).answer, /27\.00.*20\.00.*7\.00/);
const tradeoffPending = await pending(tradeoff.id, tradeoff.analysis.best.code);
await action(tradeoff.id, "APPROVE_DECISION", tradeoffPending, 409, false);
assert.equal((await action(tradeoff.id, "APPROVE_DECISION", tradeoffPending)).order.analysis.business.financial.contribution, 2000);

const batchPdf = await referencePdf("LogiWise_Batch_Incident_Report_With_Photo.pdf");
if (batchPdf) {
  const preview = await multipart("/api/incidents", { file: batchPdf, preview: "true" }, 200);
  assert.equal(preview.rows.length, 10);
  assert.equal(preview.rows.find(({ incidentNumber }) => incidentNumber === "LW-INC-007").priority, "REQUIRES_REVIEW");
}
const referenceBatch = batchPdf ? await multipart("/api/incidents", { file: batchPdf }, 201)
  : await api("/api/incidents", "POST", { source: "REFERENCE_DEMO" }, 201);
assert.equal(referenceBatch.imported, 10);
const referenceCases = (await api("/api/bootstrap?role=logistics")).incidents.filter(({ incidentNumber }) => /^LW-INC-00[1-9]$|^LW-INC-010$/.test(incidentNumber));
const counts = Object.fromEntries(["HIGH", "MEDIUM", "LOW", "REQUIRES_REVIEW"].map((state) => [state, referenceCases.filter((row) => row.analysis.priority === state).length]));
assert.deepEqual(counts, { HIGH: 2, MEDIUM: 3, LOW: 4, REQUIRES_REVIEW: 1 });
const reviewCase = referenceCases.find(({ incidentNumber }) => incidentNumber === "LW-INC-007");
assert.equal(reviewCase.trackingId, "");
assert.equal(reviewCase.slaRisk, "UNKNOWN");
assert.match((await ask("LOGISTICS", "What evidence is missing?", { id: reviewCase.id })).answer, /requires review.*shipment status/i);
await recovery(reviewCase.id, "APPROVE_PLAN", "Do not allow an unsupported plan", 409);
const correctedCase = await recovery(reviewCase.id, "EDIT_CASE", JSON.stringify({
  description: "Parcel has no confirmed delivery after its destination transfer scan.",
  shipmentStatus: "Investigation pending", trackingId: "VERIFIED-REF-007", slaHours: null,
}));
assert.equal(correctedCase.analysis.priority, "HIGH");
assert.equal(correctedCase.slaRisk, "UNKNOWN");
const damage = (await api("/api/incidents", "POST", { source: "DAMAGE_DEMO" }, 201)).incidents[0];
const generated = await recovery(damage.id, "GENERATE_DRAFT", "Use verified case facts");
assert.match(generated.communications[0].message, /photos of the item/);
assert.equal(generated.analysis.priority, "REQUIRES_REVIEW");
await recovery(damage.id, "APPROVE_DRAFT", generated.communications[0].message, 400, false);
const savedDraft = await recovery(damage.id, "APPROVE_DRAFT", generated.communications[0].message);
assert.equal(savedDraft.communications[0].approvalState, "APPROVED");
assert.equal(savedDraft.communications[0].deliveryState, "NOT_SENT");
assert.match((await ask("LOGISTICS", "How should we respond to the customer?", { id: damage.id })).answer, /photos of the item/);
assert.match((await ask("LOGISTICS", "Which incident should we handle first?")).answer, /first in the current open priority queue/);
assert.match((await ask("LOGISTICS", "Tell me the queue")).answer, /open cases across the workspace.*\n1\. /);

console.log("Workflow tests passed: SME decisions, original PDF outputs, all eight incident paths, approvals, recovery failures, ten-case queue, saved drafts and assistant workspace isolation.");
