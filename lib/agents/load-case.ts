import { db } from "../db";
import { orderInclude } from "../sme-orders";

// Same workspace scoping as the chat assistant: a record from another organisation is "not found".
const logistics = { type: "LOGISTICS", name: "SwiftTrack Logistics" };
const seller = { type: "SME", name: "HappyMart Store" };

export function loadIncident(id: string) {
  return db.incident.findFirst({
    where: { id, organisation: logistics },
    include: { actions: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] }, evidences: { select: { id: true } } },
  });
}

export function loadOrder(id: string) {
  return db.smeOrder.findFirst({ where: { id, organisation: seller }, include: orderInclude });
}
