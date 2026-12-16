// Turns a Turso backup from S3 (backups/turso-<target>-<stamp>.json.gz) back into a SQLite file.
//   node infra/restore-turso-backup.mjs --backup turso-live-....json.gz --out restored.db
// Then load it into a database with the checked copy script, for example:
//   .\infra\copy-to-turso.ps1 -Source restored.db -Target test -Replace
// The output file must not exist yet. Row counts are checked against the backup.
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createClient } from "@libsql/client";

const args = process.argv.slice(2);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const backup = option("--backup"); const out = option("--out");
if (!backup || !out) throw new Error("Usage: --backup <file.json.gz> --out <new.db>");
if (existsSync(out)) throw new Error(`${out} already exists.`);
const dump = JSON.parse(gunzipSync(readFileSync(backup)).toString("utf8"));
if (dump.format !== "logiwise-turso-backup-v1") throw new Error("Not a LogiWise Turso backup.");

const db = createClient({ url: `file:${out}` });
const value = (v) => (v && typeof v === "object" && "base64" in v ? Buffer.from(v.base64, "base64") : v);
// Tables come in name order, so children can come before parents: check foreign keys after the load instead.
await db.execute("PRAGMA foreign_keys = OFF");
const statements = [];
for (const table of dump.tables) statements.push(table.sql);
for (const sql of dump.indexes) statements.push(sql);
for (const table of dump.tables) {
  const sql = `INSERT INTO "${table.name}" (${table.columns.map((c) => `"${c}"`).join(", ")}) VALUES (${table.columns.map(() => "?").join(", ")})`;
  for (const row of table.rows) statements.push({ sql, args: row.map(value) });
}
await db.batch(statements, "write");
const broken = (await db.execute("PRAGMA foreign_key_check")).rows.length;
if (broken) throw new Error(`${broken} rows point to missing records.`);
const counts = {};
let mismatched = 0;
for (const table of dump.tables) {
  const n = Number((await db.execute(`SELECT count(*) AS c FROM "${table.name}"`)).rows[0].c);
  counts[table.name] = n; if (n !== table.rows.length) mismatched++;
}
db.close();
console.log(JSON.stringify({ backup, takenAt: dump.takenAt, source: dump.host, out, tables: dump.tables.length, indexes: dump.indexes.length, mismatched, counts }));
if (mismatched) process.exit(2);
