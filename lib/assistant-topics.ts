/**
 * Keywords that decide which server evidence the chat assistant receives (see assistant-context.ts).
 * Each pattern is tested against the lower-cased question. The English part of every pattern is unchanged;
 * the Malay part lets a question asked in Malay receive the same evidence. Short Malay words use word
 * boundaries so they do not match inside other words (for example "pelan" inside "pelanggan").
 */
const pattern = (english: string, malay: string, flags = "") => new RegExp(`${english}|${malay}`, flags);

export const assistantTopics = {
  // SME: general guidance when no order is open.
  smeProfit: pattern("contribution|profit|margin", "untung|keuntungan|sumbangan"),
  smePromise: pattern("promise|deadline|late|delay", "janji|tarikh akhir|lewat|lambat|kelewatan"),
  smeCost: pattern("cost|save|rate|courier|compar|recommend", "\\bkos\\b|jimat|\\bkadar\\b|kurier|banding|cadang|syor"),
  // Logistics: general guidance when no incident is open.
  logisticsRoute: pattern("driver|rerout|route|eta", "pemandu|laluan|anggaran tiba|bila sampai"),
  logisticsLoss: pattern("missing|lost|damage", "hilang|rosak|kerosakan"),
  logisticsPriority: pattern("priority|sla|classif|delay", "keutamaan|klasifikasi|kategori|lewat|kelewatan|tertangguh"),
  // Short follow-ups that refer to the previous question.
  followUp: pattern("^(why|how so|what about it|tell me more)[?.!]*$", "^(kenapa|mengapa|kenapa begitu|ceritakan lagi|terangkan lagi)[?.!]*$", "i"),
  // SME quotation review.
  quoteCompare: pattern("compar|alternative|options|table", "banding|alternatif|pilihan|jadual"),
  quoteRisk: pattern("risk|why|eligib|missing|valid", "risiko|kenapa|mengapa|layak|tiada|\\bsah\\b"),
  // SME: which order needs attention first.
  smeQueue: pattern("priority|prioriti|attention queue|which order.*first", "pesanan mana|uruskan dahulu|uruskan dulu|dahulukan|keutamaan|utamakan|perlu perhatian"),
  // SME: an open order.
  orderSource: pattern("source|inconsisten|conflict|invalid", "sumber|bercanggah|percanggahan|tidak konsisten|tidak sah"),
  orderBenchmark: pattern("benchmark|market rate", "penanda aras|kadar pasaran|harga pasaran"),
  orderTracking: pattern("tracking|where is|shipment status|pickup|courier request", "jejak|penjejakan|di mana|status penghantaran|pengambilan|pikap|permintaan kurier"),
  orderBooking: pattern("book|handover", "tempah|tempahan|serah"),
  orderMoney: pattern("profit|margin|cost|contribution|price", "untung|keuntungan|\\bkos\\b|sumbangan|harga"),
  orderPromise: pattern("promise|deadline|eta|commitment|late", "janji|tarikh akhir|anggaran tiba|komitmen|lewat|lambat"),
  orderRisk: pattern("risks?|not ready|problems?|priority", "risiko|belum sedia|tidak sedia|masalah|keutamaan"),
  orderCourier: pattern("courier|compar|quote|recommend|sav(e|ings)|best value", "kurier|banding|sebut harga|cadang|syor|jimat|nilai terbaik"),
  // Logistics: which incident needs attention first, and the full queue.
  logisticsQueue: pattern("priorit|which (?:case|incident)|handle first|queue", "kes mana|insiden mana|uruskan dahulu|uruskan dulu|keutamaan|utamakan|barisan"),
  logisticsQueueList: pattern("queue", "barisan|senarai kes|semua kes"),
  // Logistics: an open incident.
  logisticsOperational: pattern("driver|reassign|rerout|route|hub|investigat|claim|plan|next action|slot|redeliver|availability|capacity",
    "pemandu|ambil alih|tugaskan semula|laluan|\\bhab\\b|siasat|tuntutan|\\bpelan\\b|rancangan|langkah seterusnya|tindakan seterusnya|hantar semula|penghantaran semula|tersedia|kapasiti|muatan"),
  logisticsReply: pattern("reply|draft|respond|customer message", "balas|jawapan|draf|mesej pelanggan|beritahu pelanggan"),
  logisticsHistory: pattern("happened|history|outcome", "berlaku|sejarah|hasil|keputusan"),
  logisticsUrgency: pattern("priority|sla|urgent", "keutamaan|segera|mendesak"),
  logisticsEta: pattern("eta", "anggaran tiba|bila sampai|bila tiba"),
} as const;

export type AssistantTopic = keyof typeof assistantTopics;
