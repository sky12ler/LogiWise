import { beforeEach, describe, expect, it, vi } from "vitest";
import { profitSwapped, removeSwappedProfit } from "../lib/assistant-figures";

const converse = vi.fn();
vi.mock("../lib/ai/bedrock", () => ({ bedrockConfig: () => ({ modelId: "test", region: "test" }), converse }));
const { answerAssistant } = await import("../lib/assistant-service");
const facts = { current: { service: "Standard", profit: "RM\u00a027.00" }, alternative: { service: "Express", profit: "RM\u00a020.00" } };

describe("profit of each courier service", () => {
  it("finds the swapped profits seen in testing", () => {
    for (const text of [
      "- Choosing it keeps the profit at RM 27.00, compared to RM 20.00 with Meteor Parcel Standard.",
      "- Using it keeps the profit at RM 27.00, while Meteor Parcel Standard would lower profit to RM 20.00.",
      "Express leaves a profit of RM 27.00.",
    ]) expect(profitSwapped(text, facts), text).toBe(true);
  });
  it("accepts correct wording", () => {
    for (const text of [
      "Profit falls by RM 7.00, from RM 27.00 with Meteor Parcel Standard to RM 20.00 with Meteor Parcel Express.",
      "Profit drops from RM 27.00 to RM 20.00 if you choose Express.",
      "It costs RM 7.00 more than Meteor Parcel Standard but keeps the profit at RM 20.00.",
      "Upgrading to Express costs RM 7.00 more but keeps the profit at RM 20.00.",
      "Keeping Standard keeps the profit at RM 27.00.",
      "Switching from Standard lowers profit to RM 20.00.",
      "Express cuts profit from RM 27.00.",
      "Keuntungan turun RM 7.00, dari RM 27.00 dengan Meteor Parcel Standard kepada RM 20.00 dengan Meteor Parcel Express.",
      "如果不升级，利润将保持在 RM 27.00。",
    ]) expect(profitSwapped(text, facts), text).toBe(false);
  });
  it("removes only the swapped sentence", () => {
    expect(removeSwappedProfit("Express fits the date.\n- Choosing it keeps the profit at RM 27.00, compared to RM 20.00 with Meteor Parcel Standard.\n- You must approve it.", facts).answer)
      .toBe("Express fits the date.\n- You must approve it.");
  });
  it("does nothing without recorded figures", () => expect(profitSwapped("Express leaves a profit of RM 27.00.")).toBe(false));
});

describe("retry for a swapped profit", () => {
  const bad = "Choose Express. Choosing it keeps the profit at RM 27.00, compared to RM 20.00 with Meteor Parcel Standard.";
  const good = "Choose Express. The profit drops from RM 27.00 to RM 20.00.";
  const reply = (text: string) => ({ text, toolInput: undefined, usage: {}, latencyMs: 1 });
  const ask = () => answerAssistant({ workspace: "SME", question: "Which courier should I choose?", previousQuestions: [], demoAnswer: "d", profitFacts: facts }, new AbortController().signal);
  beforeEach(() => converse.mockReset());
  it("asks again once and shows the corrected reply", async () => {
    converse.mockResolvedValueOnce(reply(bad)).mockResolvedValueOnce(reply(good));
    expect((await ask()).answer).toBe(good);
    expect(converse).toHaveBeenCalledTimes(2);
  });
  it("removes the sentence when the second reply is also wrong, or the retry fails", async () => {
    converse.mockResolvedValueOnce(reply(bad)).mockResolvedValueOnce(reply(bad));
    expect((await ask()).answer).toBe("Choose Express.");
    converse.mockResolvedValueOnce(reply(bad)).mockRejectedValueOnce(new Error("down"));
    expect((await ask()).answer).toBe("Choose Express.");
  });
});
