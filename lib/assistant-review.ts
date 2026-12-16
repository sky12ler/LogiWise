import { questionLanguage } from "./assistant-language";

// Deterministic review of a chatbot reply before it is shown. It only removes text; it never adds facts.
// 1. The "I answer in English, Malay or Simplified Chinese" notice is removed unless the question is in another
//    language or asks for one.
// 2. Claims that a parcel will arrive on time (in English, Malay or Chinese) are removed. Statements that it may
//    NOT arrive on time are kept.
// 3. "I can't do that for you." is removed from the start of a reply to "what should I tell my customer?".

const languageNotice = [
  /[^.!?\n]*\bEnglish,? (?:Bahasa )?Malay,? (?:or|and) (?:Simplified )?Chinese\b[^.!?\n]*[.!?]?[ \t]*/gi,
  /[^.!?\n]*\bInggeris,? (?:bahasa )?Melayu,? (?:atau|dan) (?:bahasa )?(?:Cina|Mandarin)\b[^.!?\n]*[.!?]?[ \t]*/gi,
  /[^。！？\n]*英(?:语|文)[、，,]\s*马来(?:语|文)[、，,]?\s*(?:或|和|以及)?\s*(?:简体)?中文[^。！？\n]*[。！？]?/g,
];

const onTime = /\bon[- ]time\b|\btimely\b|\bpunctual(?:ly)?\b|\bin time for\b|\barrives? in time\b|tepat pada (?:masa|waktu)(?:nya)?\b|\btepat masa\b|准时|按时|如期/i;
const negation = /\b(?:not|never|unlikely|cannot|can't|won't|miss(?:es|ed)?|late|later|tidak|belum|lewat)\b|不|无法|未|没|迟/i;
const purposeClauses = [
  /,?\s*(?:in order )?(?:to|and) (?:ensure|make sure|guarantee|secure)\b[^.,;!?"“”\n]*?(?:on[- ]time|timely|punctual(?:ly)?|in time)(?:\s+(?:delivery|arrival))?/gi,
  /,?\s*(?:untuk|bagi|supaya|agar) (?:memastikan|menjamin)\b[^.,;!?"“”\n]*?(?:tepat pada (?:masa|waktu)(?:nya)?|tepat masa)\b(?: yang (?:dijanjikan|ditetapkan))?/gi,
  /,?\s*(?:untuk|bagi|supaya|agar) (?:memastikan|menjamin)\b[^.,;!?"“”\n]*?\bjanji\b[^.,;!?"“”\n]*?\b(?:dipenuhi|ditepati)\b/gi,
  /[，,]?\s*(?:以|来|从而)?(?:确保|保证)[^。，,；！？"“”\n]*?(?:准时|按时|如期)(?:送达|到达|交付)?/g,
];

// Asking what to tell a customer is a request for advice, so a refusal opening does not belong there.
const asksWhatToTell = /^\s*(?:what|how)\b[^.?!]*\b(?:tell|say|reply|inform|write)\b/i;
const refusalOpening = /^I can(?:'|’)t do that for you\.\s*/i;

function tidy(text: string) {
  return text.replace(/[ \t]+([.,;!?。，；！？])/g, "$1").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function reviewAnswer(answer: string, question: string) {
  const removed: string[] = [];
  let text = answer;
  if (questionLanguage(question) !== "Other") {
    for (const pattern of languageNotice) text = text.replace(pattern, (match) => { removed.push(match.trim()); return ""; });
  }
  if (asksWhatToTell.test(question)) text = text.replace(refusalOpening, (match) => { removed.push(match.trim()); return ""; });
  // On-time claims: first purpose clauses ("to ensure on-time delivery"), then any remaining positive sentence or bullet.
  for (const pattern of purposeClauses) text = text.replace(pattern, (match) => { removed.push(match.trim()); return ""; });
  text = text.split("\n").filter((line) => {
    const bullet = /^\s*-\s/.test(line);
    if (bullet && onTime.test(line) && !negation.test(line)) { removed.push(line.trim()); return false; }
    return true;
  }).join("\n");
  // A sentence ends at . ! ? followed by a space, a quote or the end ("RM 7.00" stays one sentence), or at 。！？.
  text = text.replace(/(?:[^.!?。！？\n"“”]|[.!?](?![\s"“”]|$))+[.!?。！？]?/g, (sentence) => {
    if (!sentence || !onTime.test(sentence) || negation.test(sentence)) return sentence;
    removed.push(sentence.trim());
    return "";
  });
  const reviewed = tidy(text);
  return reviewed ? { answer: reviewed, removed } : { answer, removed: [] };
}
