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

// The English + Malay patterns before the Chinese keywords were added (prompt v8). English and Malay matching must stay the same.
const v8: Record<AssistantTopic, RegExp> = {
  smeProfit: /contribution|profit|margin|untung|keuntungan|sumbangan/,
  smePromise: /promise|deadline|late|delay|janji|tarikh akhir|lewat|lambat|kelewatan/,
  smeCost: /cost|save|rate|courier|compar|recommend|\bkos\b|jimat|\bkadar\b|kurier|banding|cadang|syor/,
  logisticsRoute: /driver|rerout|route|eta|pemandu|laluan|anggaran tiba|bila sampai/,
  logisticsLoss: /missing|lost|damage|hilang|rosak|kerosakan/,
  logisticsPriority: /priority|sla|classif|delay|keutamaan|klasifikasi|kategori|lewat|kelewatan|tertangguh/,
  followUp: /^(why|how so|what about it|tell me more)[?.!]*$|^(kenapa|mengapa|kenapa begitu|ceritakan lagi|terangkan lagi)[?.!]*$/i,
  quoteCompare: /compar|alternative|options|table|banding|alternatif|pilihan|jadual/,
  quoteRisk: /risk|why|eligib|missing|valid|risiko|kenapa|mengapa|layak|tiada|\bsah\b/,
  smeQueue: /priority|prioriti|attention queue|which order.*first|pesanan mana|uruskan dahulu|uruskan dulu|dahulukan|keutamaan|utamakan|perlu perhatian/,
  orderSource: /source|inconsisten|conflict|invalid|sumber|bercanggah|percanggahan|tidak konsisten|tidak sah/,
  orderBenchmark: /benchmark|market rate|penanda aras|kadar pasaran|harga pasaran/,
  orderTracking: /tracking|where is|shipment status|pickup|courier request|jejak|penjejakan|di mana|status penghantaran|pengambilan|pikap|permintaan kurier/,
  orderBooking: /book|handover|tempah|tempahan|serah/,
  orderMoney: /profit|margin|cost|contribution|price|untung|keuntungan|\bkos\b|sumbangan|harga/,
  orderPromise: /promise|deadline|eta|commitment|late|janji|tarikh akhir|anggaran tiba|komitmen|lewat|lambat/,
  orderRisk: /risks?|not ready|problems?|priority|risiko|belum sedia|tidak sedia|masalah|keutamaan/,
  orderCourier: /courier|compar|quote|recommend|sav(e|ings)|best value|kurier|banding|sebut harga|cadang|syor|jimat|nilai terbaik/,
  logisticsQueue: /priorit|which (?:case|incident)|handle first|queue|kes mana|insiden mana|uruskan dahulu|uruskan dulu|keutamaan|utamakan|barisan/,
  logisticsQueueList: /queue|barisan|senarai kes|semua kes/,
  logisticsOperational: /driver|reassign|rerout|route|hub|investigat|claim|plan|next action|slot|redeliver|availability|capacity|pemandu|ambil alih|tugaskan semula|laluan|\bhab\b|siasat|tuntutan|\bpelan\b|rancangan|langkah seterusnya|tindakan seterusnya|hantar semula|penghantaran semula|tersedia|kapasiti|muatan/,
  logisticsReply: /reply|draft|respond|customer message|balas|jawapan|draf|mesej pelanggan|beritahu pelanggan/,
  logisticsHistory: /happened|history|outcome|berlaku|sejarah|hasil|keputusan/,
  logisticsUrgency: /priority|sla|urgent|keutamaan|segera|mendesak/,
  logisticsEta: /eta|anggaran tiba|bila sampai|bila tiba/,
};
const malayQuestions = [
  "pemandu mana boleh ambil alih muatan log-01, dan kenapa bukan yang lain?", "pesanan mana patut saya uruskan dahulu?",
  "kes mana perlu saya uruskan dahulu?", "tolong draf balasan kepada pelanggan", "adakah kes ini segera?", "bungkusan hilang atau rosak",
  "berapa keuntungan pesanan ini?", "adakah pesanan ini akan lewat?", "di mana bungkusan saya?", "banding kurier untuk pesanan ini", "kenapa?",
  "beritahu pelanggan tentang kelewatan", "kotak kosong", "apakah langkah seterusnya untuk log-01?", "berapa kos penghantaran?",
];

describe("assistant topic keywords in Chinese", () => {
  it("keeps English and Malay matching the same as v8", () => {
    for (const [topic, old] of Object.entries(v8) as [AssistantTopic, RegExp][]) {
      for (const question of [...englishQuestions, ...malayQuestions]) {
        expect(assistantTopics[topic].test(question), `${topic}: "${question}"`).toBe(old.test(question));
      }
    }
  });

  it("gives every topic at least one Chinese keyword, without \\b", () => {
    for (const [topic, regex] of Object.entries(assistantTopics)) {
      const chinese = regex.source.split("|").filter((part) => /[\u4e00-\u9fff]/.test(part));
      expect(chinese.length, topic).toBeGreaterThan(0);
      expect(chinese.some((part) => part.includes("\\b")), topic).toBe(false);
    }
  });

  it("routes the test questions to the right evidence", () => {
    const question = "log-01 的货物可以由哪位司机接手？为什么不是其他司机？";
    expect(v8.logisticsOperational.test(question)).toBe(false);
    expect(assistantTopics.logisticsOperational.test(question)).toBe(true);
    expect(assistantTopics.smeQueue.test("我应该先处理哪个订单？")).toBe(true);
    expect(v8.smeQueue.test("我应该先处理哪个订单？")).toBe(false);
    expect(assistantTopics.orderPromise.test("hm-v6-promise 可能会迟到，我该怎么告诉顾客？")).toBe(true);
    const chinese: [AssistantTopic, string][] = [
      ["logisticsQueue", "我应该先处理哪个案件？"], ["logisticsQueueList", "显示所有案件"], ["logisticsReply", "帮我回复客户"],
      ["logisticsUrgency", "这个案件紧急吗？还剩多少时间？"], ["logisticsLoss", "包裹丢失了"], ["logisticsHistory", "这个案件发生了什么？"],
      ["logisticsEta", "什么时候到？"], ["orderMoney", "这个订单的利润是多少？"], ["orderTracking", "我的包裹在哪里？"],
      ["orderCourier", "比较一下快递"], ["orderBooking", "帮我预订快递"], ["orderRisk", "这个订单有什么问题？"], ["orderSource", "来源数据有冲突吗？"],
      ["orderBenchmark", "市场价是多少？"], ["followUp", "为什么？"], ["quoteCompare", "比较这些选项"], ["quoteRisk", "这个报价有效吗？"],
      ["smeProfit", "怎样提高利润？"], ["smePromise", "订单会迟到吗？"], ["smeCost", "怎样节省运费？"], ["logisticsRoute", "司机路线"], ["logisticsPriority", "优先级怎么定？"],
    ];
    for (const [topic, text] of chinese) expect(assistantTopics[topic].test(text), `${topic}: "${text}"`).toBe(true);
    expect(assistantTopics.followUp.test("为什么这个订单要先处理？")).toBe(false);
  });
});
