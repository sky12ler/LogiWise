/**
 * Keywords that decide which server evidence the chat assistant receives (see assistant-context.ts).
 * Each pattern is tested against the lower-cased question. The English part of every pattern is unchanged;
 * the Malay and Simplified Chinese parts let a question asked in those languages receive the same evidence.
 * Short Malay words use word boundaries so they do not match inside other words (for example "pelan" inside
 * "pelanggan"). Chinese has no spaces between words, so the Chinese parts never use \b.
 */
const pattern = (english: string, malay: string, chinese: string, flags = "") => new RegExp(`${english}|${malay}|${chinese}`, flags);

export const assistantTopics = {
  // SME: general guidance when no order is open.
  smeProfit: pattern("contribution|profit|margin", "untung|keuntungan|sumbangan", "利润|盈利|毛利|贡献|赚"),
  smePromise: pattern("promise|deadline|late|delay", "janji|tarikh akhir|lewat|lambat|kelewatan", "承诺|截止|期限|迟到|延迟|延误|晚到"),
  smeCost: pattern("cost|save|rate|courier|compar|recommend", "\\bkos\\b|jimat|\\bkadar\\b|kurier|banding|cadang|syor", "成本|费用|运费|节省|省钱|快递|比较|对比|推荐|建议"),
  // Logistics: general guidance when no incident is open.
  logisticsRoute: pattern("driver|rerout|route|eta", "pemandu|laluan|anggaran tiba|bila sampai", "司机|改道|路线|预计到达|什么时候到|几时到"),
  logisticsLoss: pattern("missing|lost|damage", "hilang|rosak|kerosakan", "丢失|遗失|不见|损坏|破损"),
  logisticsPriority: pattern("priority|sla|classif|delay", "keutamaan|klasifikasi|kategori|lewat|kelewatan|tertangguh", "优先|分类|类别|延迟|延误"),
  // Short follow-ups that refer to the previous question.
  followUp: pattern("^(why|how so|what about it|tell me more)[?.!]*$", "^(kenapa|mengapa|kenapa begitu|ceritakan lagi|terangkan lagi)[?.!]*$",
    "^(为什么|为何|怎么说|详细说说|多说一点)[？?。.!！]*$", "i"),
  // SME quotation review.
  quoteCompare: pattern("compar|alternative|options|table", "banding|alternatif|pilihan|jadual", "比较|对比|选项|表格"),
  quoteRisk: pattern("risk|why|eligib|missing|valid", "risiko|kenapa|mengapa|layak|tiada|\\bsah\\b", "风险|为什么|为何|资格|缺少|有效"),
  // SME: which order needs attention first.
  smeQueue: pattern("priority|prioriti|attention queue|which order.*first", "pesanan mana|uruskan dahulu|uruskan dulu|dahulukan|keutamaan|utamakan|perlu perhatian",
    "哪个订单|哪一个订单|先处理|优先处理|优先|需要注意|需要关注"),
  // SME: an open order.
  orderSource: pattern("source|inconsisten|conflict|invalid", "sumber|bercanggah|percanggahan|tidak konsisten|tidak sah", "来源|不一致|冲突|无效"),
  orderBenchmark: pattern("benchmark|market rate", "penanda aras|kadar pasaran|harga pasaran", "基准|市场价|行情"),
  orderTracking: pattern("tracking|where is|shipment status|pickup|courier request", "jejak|penjejakan|di mana|status penghantaran|pengambilan|pikap|permintaan kurier",
    "追踪|跟踪|物流状态|在哪|取件|揽收|快递请求"),
  orderBooking: pattern("book|handover", "tempah|tempahan|serah", "预订|预约|交寄|交接"),
  orderMoney: pattern("profit|margin|cost|contribution|price", "untung|keuntungan|\\bkos\\b|sumbangan|harga", "利润|毛利|成本|费用|贡献|价格|价钱|赚"),
  orderPromise: pattern("promise|deadline|eta|commitment|late", "janji|tarikh akhir|anggaran tiba|komitmen|lewat|lambat", "承诺|截止|期限|预计到达|迟到|延迟|延误|晚到"),
  orderRisk: pattern("risks?|not ready|problems?|priority", "risiko|belum sedia|tidak sedia|masalah|keutamaan", "风险|未准备|没准备|问题|优先"),
  orderCourier: pattern("courier|compar|quote|recommend|sav(e|ings)|best value", "kurier|banding|sebut harga|cadang|syor|jimat|nilai terbaik",
    "快递|比较|对比|报价|推荐|建议|节省|省钱|划算|性价比"),
  // Logistics: which incident needs attention first, and the full queue.
  logisticsQueue: pattern("priorit|which (?:case|incident)|handle first|queue", "kes mana|insiden mana|uruskan dahulu|uruskan dulu|keutamaan|utamakan|barisan",
    "优先|哪个案件|哪个事件|先处理|队列"),
  logisticsQueueList: pattern("queue", "barisan|senarai kes|semua kes", "队列|案件列表|所有案件|全部案件"),
  // Logistics: an open incident.
  logisticsOperational: pattern("driver|reassign|rerout|route|hub|investigat|claim|plan|next action|slot|redeliver|availability|capacity",
    "pemandu|ambil alih|tugaskan semula|laluan|\\bhab\\b|siasat|tuntutan|\\bpelan\\b|rancangan|langkah seterusnya|tindakan seterusnya|hantar semula|penghantaran semula|tersedia|kapasiti|muatan",
    "司机|接手|接管|改派|重新指派|改道|路线|中转|枢纽|调查|索赔|计划|下一步|时段|重新派送|再派送|可用|运力|载量|容量|货物"),
  logisticsReply: pattern("reply|draft|respond|customer message", "balas|jawapan|draf|mesej pelanggan|beritahu pelanggan", "回复|答复|草稿|客户消息|告诉客户|通知客户|告诉顾客"),
  logisticsHistory: pattern("happened|history|outcome", "berlaku|sejarah|hasil|keputusan", "发生|历史|结果"),
  logisticsUrgency: pattern("priority|sla|urgent", "keutamaan|segera|mendesak", "优先|紧急|剩余时间|还剩|剩下多少|时限"),
  logisticsEta: pattern("eta", "anggaran tiba|bila sampai|bila tiba", "预计到达|什么时候到|几时到|何时到达"),
} as const;

export type AssistantTopic = keyof typeof assistantTopics;
