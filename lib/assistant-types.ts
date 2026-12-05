export type AssistantWorkspace = "SME" | "LOGISTICS";
export type AssistantProvider = "deterministic-demo" | "amazon-bedrock";
export type AssistantRecord = { id: string; reference: string; kind?: "quotation" };

export type AssistantTurn = {
  id: number;
  question: string;
  record?: AssistantRecord;
  reply?: { answer: string; provider: AssistantProvider };
};
