import assert from "node:assert/strict";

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
const batch = { rows: [incident, { ...incident, trackingId: "" }, { ...incident, incidentNumber: "", trackingId: `BATCH-ST-${run}`, category: "Missing parcel" }] };
const batchPreview = await api("/api/incidents", "POST", { ...batch, preview: true });
assert.deepEqual(batchPreview.rows.map(({ status }) => status), ["DUPLICATE", "INVALID", "READY_TO_IMPORT"]);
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
console.log("Workflow tests passed: readiness, contribution, both courier scenarios, missing costs, commitment requests, rate-change reapproval, independent recovery, and persisted decisions.");
