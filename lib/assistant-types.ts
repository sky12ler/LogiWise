export type AssistantWorkspace = "SME" | "LOGISTICS";
export type AssistantProvider = "deterministic-demo" | "amazon-bedrock";
export type AssistantRecord = { id: string; reference: string; kind?: "quotation" };

export type AssistantTurn = {
  id: number;
  question: string;
  record?: AssistantRecord;
  /** blocked: the Guardrail refused this question, so it is not sent again as an earlier question. */
  reply?: { answer: string; provider: AssistantProvider; blocked?: boolean };
};

/**
 * Earlier questions sent with a new one, so follow-ups make sense: up to 6 answered questions about the same record.
 * Questions the Guardrail blocked are left out. If they were sent again, the Guardrail would block every later message.
 */
export function earlierQuestions(turns: AssistantTurn[], turn: AssistantTurn) {
  return turns.filter((item) => item.id < turn.id && item.reply && !item.reply.blocked && item.record?.id === turn.record?.id)
    .slice(-6).map((item) => item.question);
}
