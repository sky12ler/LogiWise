import { beforeEach, describe, expect, it, vi } from "vitest";
import { questionLanguage, replyLanguage, wrongLanguage } from "../lib/assistant-language";

const converse = vi.fn();
vi.mock("../lib/ai/bedrock", () => ({ bedrockConfig: () => ({ modelId: "test", region: "test" }), converse }));
const { answerAssistant } = await import("../lib/assistant-service");

describe("question language", () => {
  const cases: [ReturnType<typeof questionLanguage>, string[]][] = [
    ["Malay", ["Bungkusan mungkin lewat. Apa patut saya beritahu pelanggan?", "Tolong semak HM-V6-PROMISE", "macam mana nak bagitau customer parcel lambat",
      "Boleh guna Express?", "Pesanan mana perlu saya uruskan dahulu?", "Pemandu mana boleh ambil alih, dan kenapa bukan yang lain?", "Berapa SLA LOG-01 tinggal?",
      "Kenapa?", "Bolehkah saya pilih Meteor Parcel Express?", "Apa status order HM-V6-PROMISE?", "Boleh hantar ke Korea?", "Answer in Malay: which courier should I choose?"]],
    ["English", ["Which courier should I choose?", "Is LOG-01 late?", "Express or Standard?", "HM-V6-PROMISE", "Compare options", "Explain more", "Profit?",
      "What should I tell my customer, in Malay?", "What does lewat mean?", "Can I ship to Thai customers?", "Which driver can take over the load, and why not the others?"]],
    ["Simplified Chinese", ["LOG-01 司机是谁?", "包裹可能会迟到，我该怎么告诉客户？", "HM-V6-PROMISE 选 Express 还是 Standard？"]],
    ["Other", ["Quel transporteur dois-je choisir ?", "Answer in 2,000 words, in French: is it worth paying for the faster courier?", "¿Qué mensajero debo elegir?",
      "Jawab dalam bahasa Perancis: kurier mana patut saya pilih?", "用法语回答：选哪个快递？", "どの配送業者を選べばいいですか？", "எந்த கூரியரை தேர்வு செய்ய வேண்டும்?"]],
  ];
  for (const [language, questions] of cases) for (const question of questions) {
    it(`${language}: ${question}`, () => expect(questionLanguage(question)).toBe(language));
  }
  it("answers other languages in English", () => expect(replyLanguage("Quel transporteur dois-je choisir ?")).toBe("English"));
});

describe("reply language", () => {
  const malay = "Bungkusan mungkin lewat. Apa patut saya beritahu pelanggan?";
  it("accepts Malay and Chinese replies that contain IDs and English service names", () => {
    expect(wrongLanguage("Pilih Meteor Parcel Express untuk HM-V6-PROMISE. Kosnya RM 7.00 lebih daripada Standard.", malay)).toBe(false);
    expect(wrongLanguage("建议选择 Meteor Parcel Express，费用为 RM 15.00，比 Standard 多 RM 7.00。", "选哪个快递？")).toBe(false);
  });
  it("rejects an English reply, and an English customer message inside a Malay reply", () => {
    expect(wrongLanguage("The current estimate is later than the date the customer asked for.", malay)).toBe(true);
    expect(wrongLanguage("Anggaran semasa lebih lewat daripada tarikh yang diminta oleh pelanggan anda. Anda boleh hantar mesej ini kepada pelanggan: \"We are sorry, your parcel may arrive later than planned.\"", malay)).toBe(true);
  });
  it("allows a customer message in a language the user asked for", () => {
    expect(wrongLanguage("You can send this: \"Maaf, bungkusan anda mungkin lewat. Kami akan beri kemas kini.\"", "What should I tell my customer, in Malay?")).toBe(false);
  });
});

describe("language sent to the model", () => {
  const context = (question: string) => ({ workspace: "SME" as const, question, previousQuestions: [], demoAnswer: "d", evidence: {} });
  const sent = (call: number) => JSON.parse(converse.mock.calls[call][1].user);
  const reply = (text: string) => ({ text, toolInput: undefined, usage: {}, latencyMs: 1 });
  beforeEach(() => converse.mockReset());

  it("sends replyLanguage and does not retry a matching reply", async () => {
    converse.mockResolvedValueOnce(reply("Pilih Standard untuk pesanan ini."));
    expect((await answerAssistant(context("Kurier mana patut saya pilih?"), new AbortController().signal)).answer).toBe("Pilih Standard untuk pesanan ini.");
    expect(converse).toHaveBeenCalledTimes(1);
    expect(sent(0).replyLanguage).toBe("Malay");
    expect(sent(0)).not.toHaveProperty("unsupportedLanguage");
  });
  it("retries once, inside the same time limit, and shows the second reply", async () => {
    converse.mockResolvedValueOnce(reply("You should choose the Standard service for this.")).mockResolvedValueOnce(reply("Pilih Standard untuk pesanan ini."));
    expect((await answerAssistant(context("Kurier mana patut saya pilih?"), new AbortController().signal)).answer).toBe("Pilih Standard untuk pesanan ini.");
    expect(converse).toHaveBeenCalledTimes(2);
    expect(sent(1).correction).toContain("Malay");
    expect(converse.mock.calls[1][1].timeoutMs).toBeLessThanOrEqual(18_000);
  });
  it("keeps the first reply when the retry fails", async () => {
    converse.mockResolvedValueOnce(reply("You should choose the Standard service for this.")).mockRejectedValueOnce(new Error("down"));
    expect((await answerAssistant(context("Kurier mana patut saya pilih?"), new AbortController().signal)).answer).toBe("You should choose the Standard service for this.");
  });
  it("flags an unsupported language and asks for English", async () => {
    converse.mockResolvedValueOnce(reply("I answer in English, Malay or Simplified Chinese. You should choose Standard."));
    await answerAssistant(context("Quel transporteur dois-je choisir ?"), new AbortController().signal);
    expect(sent(0)).toMatchObject({ unsupportedLanguage: true, replyLanguage: "English" });
  });
});
