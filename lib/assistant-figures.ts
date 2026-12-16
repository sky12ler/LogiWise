// Checks one fact the model sometimes swaps: which courier service leaves which profit. It compares the reply with the
// figures calculated by the server. It never adds or corrects a figure; it only finds and removes a swapped one.

/** The current and the recommended service with the profit each leaves, for example "RM 27.00". */
export type ProfitFacts = { current: { service: string; profit: string }; alternative: { service: string; profit: string } };

const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, " ").replace(/\bRM\s*(?=\d)/g, "RM ");
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const profitWord = /profit|earn|contribution|untung|利润/i;

function swapped(sentence: string, { current, alternative }: ProfitFacts) {
  if (!profitWord.test(sentence)) return false;
  const pairs = [current, alternative].map(({ service, profit }) => ({
    name: new RegExp(`\\b${escaped(service)}\\b`, "i"),
    // "from RM 27.00" is the starting figure, so it says nothing about the service named beside it.
    amount: new RegExp(`(?<!\\b(?:from|dari|daripada|your) )(?<!从)${escaped(plain(profit))}(?!\\d)`, "i"),
  }));
  // "Choosing it keeps the profit at RM 27.00": a change cannot keep the current profit.
  if (/\b(?:choosing|using|switching|upgrading)\b[^.]*\bkeeps?\b/i.test(sentence) && !pairs[0].name.test(sentence.split(/\bkeeps?\b/i)[0])
    && new RegExp(`\\bkeeps?\\b[^,;]*${escaped(plain(current.profit))}(?!\\d)`, "i").test(sentence)) return true;
  // Within one clause, a single service next to a single profit must be the recorded pair.
  return sentence.split(/[,;，；]|\b(?:while|whereas|but|manakala|tetapi)\b/i).some((clause) => {
    if (/\bfrom (?:the )?(?:meteor parcel )?\w+\b(?! \d)/i.test(clause) && !/\bfrom RM\b/i.test(clause)) return false;
    const names = pairs.map(({ name }) => name.test(clause));
    const amounts = pairs.map(({ amount }) => amount.test(clause));
    return names[0] !== names[1] && amounts[0] !== amounts[1] && names[0] !== amounts[0];
  });
}

// A sentence ends at . ! ? followed by a space, a quote or the end, so "RM 7.00" stays in one piece.
const sentences = /(?:[^.!?。！？\n]|[.!?](?![\s"“”]|$))+[.!?。！？]?/g;

export function profitSwapped(answer: string, facts?: ProfitFacts) {
  return Boolean(facts) && (plain(answer).match(sentences) ?? []).some((sentence) => swapped(sentence, facts!));
}

/** Removes the sentences that swap the two profits. */
export function removeSwappedProfit(answer: string, facts?: ProfitFacts) {
  if (!facts || !profitSwapped(answer, facts)) return { answer, removed: [] as string[] };
  const removed: string[] = [];
  const lines = answer.split("\n").flatMap((line) => {
    const kept = line.replace(sentences, (sentence) => {
      if (!swapped(plain(sentence), facts)) return sentence;
      removed.push(sentence.trim());
      return "";
    });
    // A line left with nothing but its bullet goes too; blank lines that were already there stay.
    return kept !== line && /^\s*-?\s*$/.test(kept) ? [] : [kept.trimEnd()];
  });
  return { answer: lines.join("\n").trim(), removed };
}
