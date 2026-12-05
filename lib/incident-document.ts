const categories: Record<string, string> = {
  "damaged parcel": "Damaged item", "damaged packaging": "Damaged packaging",
  "missing parcel": "Missing parcel", "delayed delivery": "Delay", "delay complaint": "Delay",
  "failed delivery attempt": "Failed delivery", "repeat failed delivery": "Failed delivery",
  "address clarification": "Address query", "routine enquiry": "Routine enquiry",
  "delivery status enquiry": "Routine enquiry", "conflicting proof of delivery": "Wrong delivery",
};

export function parseIncidentDocument(text: string) {
  const clean = text.replace(/\r/g, "").replace(/\nLogiWise[^\n]*Page\s*\d+/gi, "\n");
  const headings = [...clean.matchAll(/^([A-Z][A-Z0-9-]*-\d{3,})\s*\|\s*([^\n]+)$/gm)];
  return headings.map((match, index) => {
    const details = clean.slice((match.index ?? 0) + match[0].length, headings[index + 1]?.index);
    const lines = details.split(/\n(?=Status:|Reported:|Deadline \/ SLA:|Tracking(?: ID| reference)?:|Incident(?: description)?:|Customer (?:impact \/ request|\/ operational impact):|Evidence \/ limitations:|EMBEDDED PHOTO EVIDENCE|INCIDENT DETAILS)/i);
    const value = (start: RegExp) => lines.find((line) => start.test(line))?.replace(start, "").trim().split(/\n(?:EMBEDDED PHOTO EVIDENCE|Verification checklist)/i)[0].trim() || "";
    const statusLine = value(/^Status:\s*/i);
    const issue = value(/^Incident(?: description)?:\s*/i);
    const limitations = value(/^Evidence \/ limitations:\s*/i);
    const sla = value(/^Deadline \/ SLA:\s*/i);
    return {
      incidentNumber: match[1], category: categories[match[2].trim().toLowerCase()] || match[2].trim(),
      trackingId: value(/^Tracking(?: ID| reference)?:\s*/i),
      shipmentStatus: statusLine.split(/\s+Reported:/i)[0].trim(),
      description: issue, customerImpact: value(/^Customer (?:impact \/ request|\/ operational impact):\s*/i),
      evidenceNote: [limitations, sla && `Documented SLA statement: ${sla}`].filter(Boolean).join("\n"),
      reportedAtText: statusLine.match(/Reported:\s*(.+)$/i)?.[1] || value(/^Reported:\s*/i) || null,
    };
  });
}

export const referenceIncidentRows = [
  ["001", "Damaged item", "Delivered", "Customer received a crushed or torn carton. Product condition is unconfirmed.", "Customer requests an investigation and update.", "The report references an outer-carton photo. Contents damage is unverified."],
  ["002", "Missing parcel", "Investigation pending", "Shipment has no confirmed delivery or handover proof. Customer reports nonreceipt.", "Time-sensitive replacement needed by 27 Nov 2026.", "Delivery proof unavailable. Date is customer-stated."],
  ["003", "Delay", "In transit", "Estimated delivery was 24 Nov 2026. Shipment was still in transit on 26 Nov.", "Customer requests a status update.", "No guaranteed SLA supplied."],
  ["004", "Failed delivery", "Attempted", "One failed attempt because the recipient was unavailable.", "Customer requests rescheduling.", "No urgent contractual deadline documented."],
  ["005", "Damaged item", "Delivered", "Customer reports broken glassware and says photos are available but has not supplied them.", "Customer requests compensation.", "Item damage unverified."],
  ["006", "Address query", "On hold", "The reported delivery address omits the unit number.", "Customer can supply the missing detail.", "Verify unit number."],
  ["007", "Missing parcel", "", "A missing parcel complaint was submitted without a tracking reference or shipment status.", "Customer requests investigation.", "Insufficient source identifiers."],
  ["008", "Delay", "In transit", "Medical equipment needed for a scheduled appointment on 27 Nov is delayed.", "Customer highlights urgent appointment.", "Transport SLA unavailable."],
  ["009", "Routine enquiry", "Delivered", "Customer asks how to access proof of delivery.", "", "No delivery exception established."],
  ["010", "Damaged packaging", "Delivered", "Outer mailer scuffed. Customer confirms the item is intact.", "Customer provides packaging feedback.", "Cosmetic issue only."],
].map(([number, category, shipmentStatus, description, customerImpact, evidenceNote]) => ({
  incidentNumber: `LW-INC-${number}`, category, description, shipmentStatus, customerImpact, evidenceNote,
}));
