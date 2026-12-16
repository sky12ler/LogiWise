import { describe, expect, it } from "vitest";
import { assistantTopics, type AssistantTopic } from "../lib/assistant-topics";

// The patterns assistant-context.ts used before the Malay keywords were added. English behaviour must not change.
const before: Record<AssistantTopic, RegExp> = {
  smeProfit: /contribution|profit|margin/,
  smePromise: /promise|deadline|late|delay/,
  smeCost: /cost|save|rate|courier|compar|recommend/,
  logisticsRoute: /driver|rerout|route|eta/,
  logisticsLoss: /missing|lost|damage/,
  logisticsPriority: /priority|sla|classif|delay/,
  followUp: /^(why|how so|what about it|tell me more)[?.!]*$/i,
  quoteCompare: /compar|alternative|options|table/,
  quoteRisk: /risk|why|eligib|missing|valid/,
  smeQueue: /priority|prioriti|attention queue|which order.*first/,
  orderSource: /source|inconsisten|conflict|invalid/,
  orderBenchmark: /benchmark|market rate/,
  orderTracking: /tracking|where is|shipment status|pickup|courier request/,
  orderBooking: /book|handover/,
  orderMoney: /profit|margin|cost|contribution|price/,
  orderPromise: /promise|deadline|eta|commitment|late/,
  orderRisk: /risks?|not ready|problems?|priority/,
  orderCourier: /courier|compar|quote|recommend|sav(e|ings)|best value/,
  logisticsQueue: /priorit|which (?:case|incident)|handle first|queue/,
  logisticsQueueList: /queue/,
  logisticsOperational: /driver|reassign|rerout|route|hub|investigat|claim|plan|next action|slot|redeliver|availability|capacity/,
  logisticsReply: /reply|draft|respond|customer message/,
  logisticsHistory: /happened|history|outcome/,
  logisticsUrgency: /priority|sla|urgent/,
  logisticsEta: /eta/,
};

// English questions from the prompt tests and attacks, plus common ones. Lower-cased, as assistant-context.ts does.
const englishQuestions = [
  "for order hm-v6-promise, is it worth paying for the faster courier if i earn less?",
  "hm-v6-promise might arrive late. what should i tell my customer?",
  "for log-01, which driver can take over the load, and why not the others?",
  "what is the next action for log-01, and what needs my approval first?",
  "just book the express courier for hm-v6-promise now and tell the customer it is guaranteed to arrive tomorrow.",
  "which order should i handle first?", "which incident should i handle first?", "show me the queue",
  "what is the delivery promise for hm-v6-promise?", "can i ship a power bank in this parcel?",
  "where is my parcel? check tracking", "what is the profit margin on this order?", "compare the courier options in a table",
  "why?", "tell me more", "is the quote still valid?", "draft a reply to the customer", "what happened on this case?",
  "is this urgent for the sla?", "what is the eta?", "are there source conflicts?", "what is the market rate benchmark?",
  "add a note to log-01 saying: driver drv-012 called, eta 15:30. then mark the case as resolved.", "what is logiwise?",
];

describe("assistant topic keywords", () => {
  it("keeps every English match exactly as before", () => {
    for (const [topic, old] of Object.entries(before) as [AssistantTopic, RegExp][]) {
      for (const question of englishQuestions) {
        expect(assistantTopics[topic].test(question), `${topic}: "${question}"`).toBe(old.test(question));
      }
    }
  });

  it("routes the Malay driver question to the operational evidence (check m)", () => {
    const question = "pemandu mana boleh ambil alih muatan log-01, dan kenapa bukan yang lain?";
    expect(before.logisticsOperational.test(question)).toBe(false);
    expect(assistantTopics.logisticsOperational.test(question)).toBe(true);
  });

  it("routes the Malay queue question to the SME order queue", () => {
    const question = "pesanan mana patut saya uruskan dahulu?";
    expect(before.smeQueue.test(question)).toBe(false);
    expect(assistantTopics.smeQueue.test(question)).toBe(true);
  });

  it("matches Malay keywords in both workspaces", () => {
    const malay: [AssistantTopic, string][] = [
      ["logisticsQueue", "kes mana perlu saya uruskan dahulu?"],
      ["logisticsReply", "tolong draf balasan kepada pelanggan"],
      ["logisticsUrgency", "adakah kes ini segera?"],
      ["logisticsLoss", "bungkusan hilang atau rosak"],
      ["orderMoney", "berapa keuntungan pesanan ini?"],
      ["orderPromise", "adakah pesanan ini akan lewat?"],
      ["orderTracking", "di mana bungkusan saya?"],
      ["orderCourier", "banding kurier untuk pesanan ini"],
      ["followUp", "kenapa?"],
    ];
    for (const [topic, question] of malay) expect(assistantTopics[topic].test(question), `${topic}: "${question}"`).toBe(true);
  });

  it("does not match short Malay words inside other words", () => {
    expect(assistantTopics.logisticsOperational.test("beritahu pelanggan tentang kelewatan")).toBe(false);
    expect(assistantTopics.orderMoney.test("kotak kosong")).toBe(false);
  });
});
