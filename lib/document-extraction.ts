import pdf from "pdf-parse";

export async function extractPdf(file: FormDataEntryValue | null) {
  if (!(file instanceof File)) return { error: "Choose a PDF file." } as const;
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return { error: "Only PDF files are accepted." } as const;
  if (file.size > 5 * 1024 * 1024) return { error: "PDF must be 5 MB or smaller." } as const;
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
