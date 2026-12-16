// Copies a LogiWise SQLite backup (from EC2) into an EMPTY Turso database, unchanged except for dates.
//
//   node infra/copy-sqlite-to-turso.mjs --source backup.db --target test [--dry-run] [--replace]
//
// The target URL and token come from TURSO_DATABASE_URL / TURSO_AUTH_TOKEN (infra\copy-to-turso.ps1
// loads them from SSM). Safety rules:
//   - the URL must be the logiwise-<target> database; any other database (e.g. logiwise-vercel-demo) is refused
//   - the target must have no tables, unless --replace is given (Stage 3 re-copy to logiwise-live)
//   - everything is written in one transaction, so a failure leaves the target as it was
//
// Dates: EC2 has DateTime columns holding a mix of integer epoch ms and ISO text. Every date is written in
// the format the Prisma libSQL adapter itself writes, e.g. 2026-12-06T01:38:01.707+00:00. The script proves
// each date cell keeps the same instant (epoch ms) before writing, and checks every cell again after reading
// the copy back. Nothing secret is printed.
import { readFileSync } from "node:fs";
import { createClient } from "@libsql/client";

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const source = option("--source");
const target = option("--target");
const dryRun = args.includes("--dry-run");
const replace = args.includes("--replace");
if (!source || !["test", "live"].includes(target)) throw new Error("Usage: --source <file.db> --target test|live [--dry-run] [--replace]");

// DateTime columns per model, from the Prisma schema (table and column names match: no @map in the schema).
const dateColumns = new Map();
let model;
for (const line of readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8").split(/\r?\n/)) {
  const start = line.match(/^model (\w+) \{/);
  if (start) { model = start[1]; dateColumns.set(model, new Set()); continue; }
  if (line.startsWith("}")) { model = undefined; continue; }
  const field = model && line.match(/^\s+(\w+)\s+DateTime\??(\s|$)/);
  if (field) dateColumns.get(model).add(field[1]);
}

const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+00:00$/;
const toIso = (ms) => new Date(ms).toISOString().replace("Z", "+00:00");
/** Epoch ms of a stored date the way the adapter reads it: numbers are epoch ms, text is parsed. */
function instant(value) {
  if (typeof value === "number" || typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    if (/^-?\d+$/.test(value)) return Number(value);
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) throw new Error(`Unreadable date: ${value}`);
    return ms;
  }
  throw new Error(`Unexpected date type: ${typeof value}`);
}

const src = createClient({ url: `file:${source}` });
const tables = (await src.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%' ORDER BY name")).rows
  .map((row) => ({ name: String(row.name), sql: String(row.sql) }));
const indexes = (await src.execute("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL ORDER BY name")).rows.map((row) => String(row.sql));

// Insert parents before children so the copy is valid even with foreign keys enforced.
const parents = new Map();
for (const table of tables) {
  const fks = (await src.execute(`PRAGMA foreign_key_list("${table.name}")`)).rows.map((row) => String(row.table)).filter((name) => name !== table.name);
  parents.set(table.name, new Set(fks));
}
const ordered = [];
const visit = (name, path = new Set()) => {
  if (ordered.includes(name)) return;
  if (path.has(name)) throw new Error(`Foreign key cycle at ${name}`);
  path.add(name);
  for (const parent of parents.get(name) ?? []) if (parents.has(parent)) visit(parent, path);
  path.delete(name);
  ordered.push(name);
};
for (const table of tables) visit(table.name);

const stats = { rows: {}, dates: { integerToIso: 0, textKept: 0, textReformatted: 0, nulls: 0 }, textFormats: {} };
const copy = new Map();
for (const name of ordered) {
  const result = await src.execute(`SELECT * FROM "${name}"`);
  const columns = result.columns;
  const pk = (await src.execute(`PRAGMA table_info("${name}")`)).rows.filter((row) => Number(row.pk) > 0).map((row) => String(row.name));
  if (!pk.length) throw new Error(`${name} has no primary key`);
  const dates = dateColumns.get(name) ?? new Set();
  const rows = result.rows.map((row) => columns.map((column) => {
    const value = row[column];
    if (!dates.has(column)) return value instanceof ArrayBuffer ? new Uint8Array(value) : value;
    if (value === null) { stats.dates.nulls++; return null; }
    const ms = instant(value);
    // Epoch milliseconds between 2001 and 2100; anything else (e.g. seconds) would be misread, so stop.
    if (!(ms > 1e12 && ms < 4.1e12)) throw new Error(`${name}.${column} has a date outside 2001-2100: ${value}`);
    const written = toIso(ms);
    if (instant(written) !== ms) throw new Error(`Date changed in ${name}.${column}`);
    if (typeof value === "string") {
      const format = value.replace(/\d/g, "9");
      stats.textFormats[format] = (stats.textFormats[format] ?? 0) + 1;
      if (value === written) stats.dates.textKept++; else stats.dates.textReformatted++;
    } else stats.dates.integerToIso++;
    return written;
  }));
  stats.rows[name] = rows.length;
  copy.set(name, { columns, pk, rows, dates, original: result.rows });
}

const summary = () => JSON.stringify({ source, target, dryRun, tables: ordered.length, indexes: indexes.length, ...stats }, null, 2);
if (dryRun) { console.log(summary()); process.exit(0); }

const url = process.env.TURSO_DATABASE_URL?.trim();
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
if (!url || !authToken) throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required.");
const host = new URL(url.replace(/^libsql:/, "https:")).host;
if (!new RegExp(`^logiwise-${target}-[a-z0-9-]+(\\.[a-z0-9-]+)*\\.turso\\.io$`).test(host)) throw new Error(`Refusing: ${host} is not the logiwise-${target} database.`);
const dst = createClient({ url, authToken });

const existing = (await dst.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_litestream%' AND name NOT LIKE 'libsql_%'")).rows.map((row) => String(row.name));
if (existing.length && !replace) throw new Error(`Refusing: logiwise-${target} already has ${existing.length} tables. Use --replace only for the planned re-copy.`);

const statements = [];
// Children first when dropping.
for (const name of [...existing].sort((a, b) => ordered.indexOf(b) - ordered.indexOf(a))) statements.push(`DROP TABLE IF EXISTS "${name}"`);
for (const name of ordered) statements.push(tables.find((table) => table.name === name).sql);
for (const sql of indexes) statements.push(sql);
for (const name of ordered) {
  const { columns, rows } = copy.get(name);
  const sql = `INSERT INTO "${name}" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`;
  for (const row of rows) statements.push({ sql, args: row });
}
await dst.batch(statements, "write");

// Read everything back and compare every cell: same rows, same values, same instant for dates.
const differences = [];
for (const name of ordered) {
  const { columns, pk, rows, dates, original } = copy.get(name);
  const back = (await dst.execute(`SELECT * FROM "${name}"`)).rows;
  if (back.length !== rows.length) differences.push(`${name}: ${back.length} rows instead of ${rows.length}`);
  const key = (row) => pk.map((column) => String(row[column])).join("|");
  const byKey = new Map(back.map((row) => [key(row), row]));
  for (const row of original) {
    const copied = byKey.get(key(row));
    if (!copied) { differences.push(`${name} ${key(row)}: missing`); continue; }
    for (const column of columns) {
      const before = row[column];
      const after = copied[column];
      if (dates.has(column)) {
        if (before === null ? after !== null : after === null || instant(before) !== instant(after) || !isoPattern.test(String(after))) differences.push(`${name}.${column} ${key(row)}`);
      } else {
        const same = before instanceof ArrayBuffer ? Buffer.from(before).equals(Buffer.from(after)) : before === after;
        if (!same) differences.push(`${name}.${column} ${key(row)}`);
      }
    }
  }
}
console.log(summary());
console.log(JSON.stringify({ targetHost: host, verifiedCells: "all", differences: differences.length, examples: differences.slice(0, 20) }, null, 2));
if (differences.length) process.exit(2);
