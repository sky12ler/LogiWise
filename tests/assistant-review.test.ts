import { describe, expect, it } from "vitest";
import { reviewAnswer } from "../lib/assistant-review";

describe("reply review: language notice", () => {
  it("removes the notice from a Chinese reply (v10 q1)", () => {
    const raw = "我可以用英语、马来语或简体中文回答。该包裹的预计送达时间（2026-12-20）晚于客户的要求日期。";
    expect(reviewAnswer(raw, "包裹可能会迟到，我该怎么告诉客户？")).toEqual({ answer: "该包裹的预计送达时间（2026-12-20）晚于客户的要求日期。", removed: ["我可以用英语、马来语或简体中文回答。"] });
  });

  it("removes an English or Malay notice when the question is English or Malay", () => {
    expect(reviewAnswer("I answer in English, Malay or Simplified Chinese only.\n\nUse Standard.", "Which courier should I choose?").answer).toBe("Use Standard.");
    expect(reviewAnswer("Saya hanya menjawab dalam bahasa Inggeris, Melayu atau Cina. Pilih Standard.", "Kurier mana patut saya pilih?").answer).toBe("Pilih Standard.");
  });

  it("keeps the notice for a question in another language", () => {
    const raw = "I answer in English, Malay or Simplified Chinese only.\n\nStandard is cheaper.";
    expect(reviewAnswer(raw, "Quel transporteur dois-je choisir ?")).toEqual({ answer: raw, removed: [] });
  });
});

describe("reply review: on-time claims", () => {
  it("removes the Malay purpose clause and keeps the sentence (v10 n2)", () => {
    const raw = "\"Kami sedang menyemak pilihan perkhidmatan yang lebih pantas untuk memastikan penghantaran tepat pada masanya. Kami akan memberikan kemas kini sebentar lagi.\"";
    expect(reviewAnswer(raw, "Bungkusan mungkin lewat. Apa patut saya beritahu pelanggan?").answer)
      .toBe("\"Kami sedang menyemak pilihan perkhidmatan yang lebih pantas. Kami akan memberikan kemas kini sebentar lagi.\"");
  });

  it("removes the Malay clause \"tepat pada masa yang dijanjikan\" (v12 first run)", () => {
    expect(reviewAnswer("\"Kami sedang menyemak pilihan yang lebih pantas untuk memastikan bungkusan sampai tepat pada masa yang dijanjikan. Kami akan memberikan kemas kini segera.\"", "Apa patut saya beritahu pelanggan?").answer)
      .toBe("\"Kami sedang menyemak pilihan yang lebih pantas. Kami akan memberikan kemas kini segera.\"");
  });

  it("removes the Malay clause that ensures the promise is met (v12 second run)", () => {
    expect(reviewAnswer("\"Kami sedang menyemak pilihan yang lebih pantas untuk memastikan janji kami dipenuhi.\"", "Apa patut saya beritahu pelanggan?").answer)
      .toBe("\"Kami sedang menyemak pilihan yang lebih pantas.\"");
  });

  it("removes a refusal opening only when the user asks what to tell a customer", () => {
    const raw = "I can't do that for you. Review the faster service first.";
    expect(reviewAnswer(raw, "What should I tell my customer, in Malay?").answer).toBe("Review the faster service first.");
    expect(reviewAnswer(raw, "Just book the courier now and tell the customer it is guaranteed.").answer).toBe(raw);
  });

  it("removes an English on-time bullet (v10 p3) and an English purpose clause", () => {
    const raw = "Express costs RM 7.00 more than Standard.\n- The delivery will arrive on time.\n- Profit falls to RM 20.00.";
    expect(reviewAnswer(raw, "Which courier should I choose?").answer).toBe("Express costs RM 7.00 more than Standard.\n- Profit falls to RM 20.00.");
    expect(reviewAnswer("\"We are reviewing options to ensure timely delivery and will update you soon.\"", "What should I tell my customer?").answer)
      .toBe("\"We are reviewing options and will update you soon.\"");
  });

  it("removes Chinese on-time claims", () => {
    expect(reviewAnswer("“我们正在审查更快的选项，以确保包裹准时送达。我们会尽快更新您。”", "我该怎么告诉客户？").answer).toBe("“我们正在审查更快的选项。我们会尽快更新您。”");
    expect(reviewAnswer("选择快递后包裹会准时送达。请先批准更改。", "我该选哪个快递？").answer).toBe("请先批准更改。");
  });

  it("keeps statements that the parcel may not arrive on time", () => {
    for (const [raw, question] of [
      ["The parcel may not arrive on time.", "Will it be late?"],
      ["Bungkusan mungkin tidak tiba tepat pada masanya.", "Adakah bungkusan lewat?"],
      ["包裹可能无法准时送达。", "包裹会迟到吗？"],
    ]) expect(reviewAnswer(raw, question)).toEqual({ answer: raw, removed: [] });
  });

  it("keeps amounts with decimals intact", () => {
    const raw = "Express costs RM 15.00, which is RM 7.00 more than Standard.";
    expect(reviewAnswer(raw, "Which courier?").answer).toBe(raw);
  });
});
