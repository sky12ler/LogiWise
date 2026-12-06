import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client/web";

// `--vercel-build` runs from `npm run build`: it sets up or upgrades the hosted database only on Vercel production
// builds, using the project's own environment variables, and does nothing for local or preview builds.
const vercelBuild = process.argv.includes("--vercel-build");
if (vercelBuild && (process.env.VERCEL !== "1" || process.env.VERCEL_ENV !== "production")) {
  console.log("Hosted database setup skipped: not a Vercel production build.");
  process.exit(0);
}

if (!vercelBuild) {
  for (const name of [".env.local", ".env"]) {
    const path = new URL(`../${name}`, import.meta.url);
    if (existsSync(path)) loadEnvFile(path);
  }
}

const url = process.env.TURSO_DATABASE_URL?.trim();
const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
if (!url || !/^(libsql|https?):\/\/[^\s]+$/.test(url) || !authToken) {
  console.error(vercelBuild
    ? "Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the Vercel project environment for production builds."
    : "Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the environment or a local .env.local file.");
  process.exit(1);
}

const require = createRequire(import.meta.url);
const schema = fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url));
const generated = spawnSync(process.execPath, [
  require.resolve("prisma/build/index.js"), "migrate", "diff", "--from-empty", "--to-schema-datamodel", schema, "--script",
], { encoding: "utf8", env: { ...process.env, RUST_LOG: process.env.RUST_LOG || "info" } });
if (generated.status !== 0 || !generated.stdout?.trim()) {
  console.error("Could not generate the hosted SQLite schema. Run npm ci and verify the local Prisma installation.");
  process.exit(1);
}

const sql = generated.stdout.replace(/\r\n/g, "\n").trim();
const signature = createHash("sha256").update(sql).digest("hex");

// Reviewed, purely additive upgrade from the V6 schema (prisma/schema.v6.prisma): new nullable or defaulted columns and a new
// table only. Prisma's generated diff rebuilds the Incident table, which could cascade-delete case history, so it is not used.
const v6Schema = fileURLToPath(new URL("../prisma/schema.v6.prisma", import.meta.url));
const v6Generated = existsSync(v6Schema) ? spawnSync(process.execPath, [
  require.resolve("prisma/build/index.js"), "migrate", "diff", "--from-empty", "--to-schema-datamodel", v6Schema, "--script",
], { encoding: "utf8" }) : null;
const v6Signature = v6Generated?.status === 0 && v6Generated.stdout?.trim()
  ? createHash("sha256").update(v6Generated.stdout.replace(/\r\n/g, "\n").trim()).digest("hex") : null;
const upgradeFromV6 = [
  'ALTER TABLE "Incident" ADD COLUMN "rootCause" TEXT',
  'ALTER TABLE "Incident" ADD COLUMN "secondaryImpacts" JSONB',
  'ALTER TABLE "Incident" ADD COLUMN "recoveryStrategy" TEXT',
  'ALTER TABLE "Incident" ADD COLUMN "recoveryCondition" TEXT',
  `ALTER TABLE "Incident" ADD COLUMN "executionStatus" TEXT NOT NULL DEFAULT 'NONE'`,
  'ALTER TABLE "Incident" ADD COLUMN "feasibilityState" TEXT',
  'ALTER TABLE "Incident" ADD COLUMN "priorityDetail" JSONB',
  'ALTER TABLE "IncidentAction" ADD COLUMN "actionKey" TEXT',
  'ALTER TABLE "IncidentAction" ADD COLUMN "planVersion" INTEGER',
  `CREATE TABLE "RecoveryPlan" (
    "id" TEXT NOT NULL PRIMARY KEY, "incidentId" TEXT NOT NULL, "version" INTEGER NOT NULL, "planKey" TEXT NOT NULL,
    "condition" TEXT NOT NULL, "strategy" TEXT NOT NULL, "status" TEXT NOT NULL, "feasibilityState" TEXT NOT NULL,
    "selection" JSONB NOT NULL, "snapshot" JSONB NOT NULL, "decisionReason" TEXT, "acceptedBy" TEXT, "acceptedAt" DATETIME,
    "approvedBy" TEXT, "approvedAt" DATETIME, "closedAt" DATETIME, "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RecoveryPlan_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident" ("id") ON DELETE CASCADE ON UPDATE CASCADE)`,
  'CREATE UNIQUE INDEX "RecoveryPlan_incidentId_version_key" ON "RecoveryPlan"("incidentId", "version")',
];
let client;
let transaction;

try {
  client = createClient({ url, authToken });
  transaction = await client.transaction("write");
  const { rows: tables } = await transaction.execute(
    "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT GLOB 'sqlite_*'",
  );
  if (!tables.length) {
    await transaction.executeMultiple(sql);
    await transaction.execute("CREATE TABLE _logiwise_setup (schema_signature TEXT PRIMARY KEY)");
    await transaction.execute({ sql: "INSERT INTO _logiwise_setup (schema_signature) VALUES (?)", args: [signature] });
    await transaction.commit();
    console.log("Hosted LogiWise schema initialised.");
  } else if (tables.some(({ name }) => name === "_logiwise_setup") &&
    (await transaction.execute("SELECT schema_signature FROM _logiwise_setup")).rows[0]?.schema_signature === signature) {
    await transaction.rollback();
    console.log("Hosted LogiWise schema is already initialised.");
  } else if (v6Signature && tables.some(({ name }) => name === "_logiwise_setup") &&
    (await transaction.execute("SELECT schema_signature FROM _logiwise_setup")).rows[0]?.schema_signature === v6Signature) {
    for (const statement of upgradeFromV6) await transaction.execute(statement);
    await transaction.execute({ sql: "UPDATE _logiwise_setup SET schema_signature = ?", args: [signature] });
    await transaction.commit();
    console.log("Hosted LogiWise schema upgraded from V6. Existing recovery approvals must be accepted and approved again.");
  } else {
    console.error("This database already contains tables or has a different LogiWise schema. Choose a new demo database or apply a reviewed migration.");
    process.exitCode = 1;
  }
} catch {
  console.error("Hosted database setup failed. Check the database URL, token write permissions, and connectivity.");
  process.exitCode = 1;
} finally {
  transaction?.close();
  client?.close();
}
