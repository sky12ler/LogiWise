// The only language check for the chatbot. The server decides the reply language and tells the model, so the reply
// does not depend on the model noticing the question's language among English evidence.

export type ReplyLanguage = "English" | "Malay" | "Simplified Chinese";
export type QuestionLanguage = ReplyLanguage | "Other";

const words = (list: string) => new Set(list.split(" "));

// Formal and informal Malay. Words that are also common in other languages (di, dia, para, kan) are left out.
const malay = words("saya aku awak anda kami kita mereka apa mana siapa bila kenapa mengapa berapa bagaimana macam camna patut perlu boleh mesti harus akan sudah telah dah belum masih sedang nak hendak mahu kena tak tidak bukan jangan tiada ada ini itu yang untuk dengan dan atau tetapi tapi kalau jika kerana sebab supaya pada dari daripada ke dalam oleh lebih kurang juga saja sahaja sekarang nanti esok semalam hari minggu masa tinggal lagi dulu dahulu pesanan bungkusan pelanggan pemandu penghantaran hantar sampai tiba laluan kurier lewat lambat cepat pantas awal mungkin uruskan urus pilih pilihan guna gunakan ambil alih lain semak periksa tolong sila bantu beritahu bagitau bagitahu cakap jawab terangkan jelaskan ceritakan bandingkan banding untung keuntungan rugi kos harga murah mahal bayar berbaloi rosak hilang masalah kes insiden langkah tindakan seterusnya kelulusan lulus luluskan tempah batal batalkan buat cara adalah ialah semua paling terbaik satu dua kenderaan lori muatan keutamaan maaf terima kasih");
// English function words. Nouns that Malay speakers borrow (customer, courier, parcel, Express) are not evidence of English.
const english = words("the a an is are was were be been what which who whose why how when where should could would can will shall may might must do does did has have had my i we our us to for of and or but if not this that these those it its you your they their them he she with from at by as than then there please about into after before now still because so");
const borrowed = words("order orders courier couriers customer customers parcel parcels driver drivers vehicle route routes delivery deliver tracking status booking book quote quotes profit cost costs price cheap cheaper cheapest best fast faster fastest late delay delayed damaged lost missing risk risks priority urgent first next step steps action plan approve approval sla eta time left remaining compare choose explain show list tell write send draft reply message help summary summarise summarize option options alternative alternatives standard express worth refund cancel details more less all hi hello hey thanks thank ok okay yes no problem problems incident incidents case cases shipment today tomorrow");

const otherName = "french|fran[cç]ais|spanish|espa[nñ]ol|german|deutsch|japanese|korean|thai|tamil|hindi|arabic|italian|portuguese|russian|vietnamese|tagalog|dutch|perancis|sepanyol|jerman|jepun|korea|arab|itali|rusia|vietnam";
const asksOther = new RegExp(`\\b(?:in|into|to|en|bahasa)\\s+(?:${otherName})\\b(?!\\s+(?:customer|buyer|address|market))|(?:用|以|成)\\s*(?:日|韩|法|德|西班牙|泰|泰米尔|阿拉伯|俄|越南|意大利)(?:语|文)`, "i");
const asksSupported: [RegExp, ReplyLanguage][] = [
  [/\b(?:answer|reply|respond|jawab|balas)(?:\s+(?:me|saya))?\s+(?:in|dalam)\s+(?:bahasa\s+)?(?:malay|melayu)\b|用马来(?:语|文)(?:回答|回复)/i, "Malay"],
  [/\b(?:answer|reply|respond|jawab|balas)(?:\s+(?:me|saya))?\s+(?:in|dalam)\s+(?:bahasa\s+)?(?:english|inggeris)\b|用英(?:语|文)(?:回答|回复)/i, "English"],
  [/\b(?:answer|reply|respond|jawab|balas)(?:\s+(?:me|saya))?\s+(?:in|dalam)\s+(?:bahasa\s+)?(?:simplified\s+)?(?:chinese|mandarin|cina)\b|用(?:简体)?中文(?:回答|回复)/i, "Simplified Chinese"],
];
const namesSupported = /\b(?:english|inggeris|malay|melayu|chinese|mandarin|cina)\b|英语|英文|马来语|马来文|中文|华语/i;

const han = /[\u4e00-\u9fff]/g;
const kana = /[\u3040-\u30ff]/;
// Record IDs in capitals (HM-V6-PROMISE, LOG-01, DRV-012) and service names say nothing about the language.
const neutral = /\b[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+\b|\bmeteor parcel\b|\bkilat kurier\b|\bpos laju\b/gi;

function score(text: string) {
  const tokens = text.replace(neutral, (match) => /^[A-Z0-9-]+$/.test(match) || !match.includes("-") ? " " : match)
    .toLowerCase().match(/\p{L}+/gu) ?? [];
  const isMalay = (word: string) => malay.has(word) || /(?:kah|lah|nya)$/.test(word) && malay.has(word.replace(/(?:kah|lah|nya)$/, ""));
  return {
    total: tokens.length,
    malay: tokens.filter(isMalay).length,
    english: tokens.filter((word) => english.has(word)).length,
    known: tokens.filter((word) => english.has(word) || borrowed.has(word)).length,
    han: text.match(han)?.length ?? 0,
  };
}

/** The language a question is written in, or the one it asks for. "Other" is answered in English with a short notice. */
export function questionLanguage(question: string): QuestionLanguage {
  if (asksOther.test(question) || kana.test(question)) return "Other";
  const asked = asksSupported.find(([pattern]) => pattern.test(question));
  if (asked) return asked[1];
  const found = score(question);
  if (found.han) return "Simplified Chinese";
  if (found.malay && found.malay >= found.english) return "Malay";
  // Nothing but IDs, or at least half recognisable English: English is the default.
  return found.english || found.known * 2 >= found.total ? "English" : "Other";
}

export const replyLanguage = (question: string): ReplyLanguage => {
  const language = questionLanguage(question);
  return language === "Other" ? "English" : language;
};

/** The main language of a reply. English terms and IDs inside a Malay or Chinese reply are normal. */
function textLanguage(text: string): ReplyLanguage {
  const found = score(text);
  if (found.han >= 10 || found.han > found.total) return "Simplified Chinese";
  return found.malay > found.english ? "Malay" : "English";
}

/** True when the reply, or a customer message quoted in it, is not in the expected language. */
export function wrongLanguage(answer: string, question: string) {
  const expected = replyLanguage(question);
  if (textLanguage(answer) !== expected) {
    // "What should I tell my customer, in Malay?" may rightly be mostly Malay.
    return !namesSupported.test(question);
  }
  if (namesSupported.test(question)) return false;
  const quoted = [...answer.matchAll(/["“]([^"“”]+)["”]/g)].map((match) => match[1]);
  return quoted.some((message) => {
    const { total, han: characters } = score(message);
    return (total >= 6 || characters >= 10) && textLanguage(message) !== expected;
  });
}
