import pdf from "pdf-parse";
import type { Attachment } from "./ai/bedrock";

export async function extractPdf(file: FormDataEntryValue | null) {
  if (!(file instanceof File)) return { error: "Choose a PDF file." } as const;
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return { error: "Only PDF files are accepted." } as const;
  if (file.size > 4 * 1024 * 1024) return { error: "PDF must be 4 MB or smaller. Please compress it or split it into smaller files." } as const;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.subarray(0, 5).toString() !== "%PDF-") return { error: "The file does not contain a PDF document." } as const;
    const result = await pdf(bytes, { max: 41 });
    if (result.numpages > 40 || result.text.length > 100_000) return { error: "PDF must contain at most 40 pages and 100,000 characters." } as const;
    return { fileName: file.name, pageCount: result.numpages, text: result.text.trim() } as const;
  } catch {
    return { error: "Could not extract selectable text from this PDF. Check that it opens and is not password-protected." } as const;
  }
}

// Limits for a quotation sent to the AI reader. Bedrock accepts images up to 3.75 MB.
// Files are capped at 4 MB because the hosting (API Gateway and Lambda) limits a request to about 6 MB after encoding.
export const quotationFileLimits = { pdfBytes: 4 * 1024 * 1024, imageBytes: 3.75 * 1024 * 1024, pdfPages: 20 };

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((value, index) => bytes[index] === value);

/** Pages in a PDF counted from its page objects, without running a PDF engine. 0 when they are compressed and can't be counted. */
export function countPdfPages(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g)?.length ?? 0;
}

/**
 * Reads an uploaded quotation for the AI reader. The type comes from the file's first bytes, never its name,
 * so a file renamed to .pdf is rejected. No PDF engine runs on this path.
 */
export async function readQuotationFile(file: FormDataEntryValue | null) {
  if (!(file instanceof File)) return { error: "Choose a quotation PDF or photo." } as const;
  if (file.size > quotationFileLimits.pdfBytes) return { error: "The file must be 4 MB or smaller. Please compress it or take a smaller photo." } as const;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const attachment: Attachment | null = startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) ? { kind: "document", format: "pdf", bytes }
    : startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? { kind: "image", format: "png", bytes }
    : startsWith(bytes, [0xff, 0xd8, 0xff]) ? { kind: "image", format: "jpeg", bytes } : null;
  if (!attachment) return { error: "Only PDF, PNG or JPG files are accepted. This file's contents don't match any of them." } as const;
  if (attachment.kind === "image" && bytes.length > quotationFileLimits.imageBytes) return { error: "Photos must be 3.75 MB or smaller." } as const;
  const pageCount = attachment.kind === "document" ? countPdfPages(bytes) : 1;
  if (pageCount > quotationFileLimits.pdfPages) return { error: `A quotation PDF can have at most ${quotationFileLimits.pdfPages} pages.` } as const;
  return { fileName: file.name, pageCount, attachment } as const;
}
