export function parseCsv(text: string, required: string[]) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && !field.trim()) {
      quoted = true;
    } else if (char === "," || char === "\n" || char === "\r") {
      row.push(field.trim());
      field = "";
      if (char !== ",") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (char === "\r" && input[i + 1] === "\n") i++;
      }
    } else field += char;
  }
  if (quoted) throw new Error("The CSV contains an unclosed quoted field.");
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  const header = rows.shift() ?? [];
  const missing = required.filter((column) => !header.includes(column));
  if (missing.length) throw new Error(`Missing CSV columns: ${missing.join(", ")}.`);
  if (new Set(header).size !== header.length || header.some((column) => !column)) throw new Error("CSV headers must be unique and nonempty.");
  if (rows.length > 100) throw new Error("Upload at most 100 CSV records at a time.");
  return rows.map((values, index) => ({
    row: index + 2,
    values: Object.fromEntries(header.map((key, i) => [key, values[i] ?? ""])),
    error: values.length === header.length ? "" : "Column count differs from the header.",
  }));
}
