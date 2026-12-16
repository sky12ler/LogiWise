// Builds the AWS Lambda code package from the Next.js standalone output.
// Run after `npx next build`:  node lambda/package.mjs
// Writes .lambda-build/logiwise-lambda.zip (Linux arm64, Node 24). Secrets are never packaged:
// .env files and local evidence files are removed, and the build fails if any remain.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { build } from "esbuild";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");
const out = join(root, ".lambda-build");
const app = join(out, "app");
if (!existsSync(join(standalone, "server.js"))) throw new Error("Run `npx next build` first (output: standalone).");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(standalone, app, { recursive: true });
cpSync(join(root, ".next", "static"), join(app, ".next", "static"), { recursive: true });
if (existsSync(join(root, "public"))) cpSync(join(root, "public"), join(app, "public"), { recursive: true });

// Remove local-only files: environment files (they hold secrets), local evidence and the Next cache.
for (const name of readdirSync(app)) if (name.startsWith(".env")) rmSync(join(app, name), { force: true });
rmSync(join(app, ".logiwise-evidence"), { recursive: true, force: true });
rmSync(join(app, ".next", "cache"), { recursive: true, force: true });

// Windows-only native files can't run on Lambda.
const modules = join(app, "node_modules");
for (const name of readdirSync(join(modules, "@img"))) if (name.includes("win32")) rmSync(join(modules, "@img", name), { recursive: true, force: true });
for (const name of readdirSync(join(modules, "@logiwise", "prisma"))) if (name.endsWith(".dll.node")) rmSync(join(modules, "@logiwise", "prisma", name));
if (!readdirSync(join(modules, "@logiwise", "prisma")).some((name) => name.includes("linux-arm64-openssl-3.0.x"))) {
  throw new Error("The Prisma linux-arm64 query engine is missing. Run `npx prisma generate`.");
}

// sharp (used by next/image) needs its Linux arm64 build.
const sharpVersion = JSON.parse(readFileSync(join(modules, "sharp", "package.json"), "utf8")).version;
const sharpTmp = join(tmpdir(), `logiwise-sharp-${sharpVersion}`);
if (!existsSync(join(sharpTmp, "node_modules", "@img", "sharp-linux-arm64"))) {
  mkdirSync(sharpTmp, { recursive: true });
  writeFileSync(join(sharpTmp, "package.json"), "{\"private\":true}");
  execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--no-save", "--no-audit", "--no-fund", "--os=linux", "--cpu=arm64", "--libc=glibc", `sharp@${sharpVersion}`],
    { cwd: sharpTmp, stdio: "inherit", shell: process.platform === "win32" }); // fixed arguments only, nothing user-supplied
}
for (const name of readdirSync(join(sharpTmp, "node_modules", "@img"))) {
  if (name.includes("linux-arm64")) cpSync(join(sharpTmp, "node_modules", "@img", name), join(modules, "@img", name), { recursive: true });
}

// The startup wrapper, bundled with the SSM client it needs.
await build({ entryPoints: [join(root, "lambda", "start.mjs")], outfile: join(app, "start.mjs"), bundle: true, platform: "node", target: "node24", format: "esm",
  external: ["./server.js"], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, logLevel: "warning" });
// The Turso backup function (handler backup.handler), bundled with its clients. It shares this package.
await build({ entryPoints: [join(root, "lambda", "backup.mjs")], outfile: join(app, "backup.mjs"), bundle: true, platform: "node", target: "node24", format: "esm",
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, logLevel: "warning" });
writeFileSync(join(app, "run.sh"), readFileSync(join(root, "lambda", "run.sh"), "utf8").replace(/\r\n/g, "\n"));

// Safety check: nothing secret-looking may be in the package.
const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const info = lstatSync(path);
    if (info.isDirectory()) walk(path);
    else if (name.endsWith(".dll.node")) rmSync(path); // Windows Prisma engines, also in the hashed copy under .next/node_modules
    else files.push(path);
  }
})(app);
const leaked = files.map((path) => relative(app, path).split(sep).join("/")).filter((path) => /(^|\/)\.env(\.|$)|(^|\/)\.logiwise-evidence\/|\.tmp\.|\.pem$|\.key$|(^|\/)dev\.db/.test(path) && !path.startsWith("node_modules/"));
if (leaked.length) throw new Error(`Refusing to package local files: ${leaked.join(", ")}`);

// A zip with Unix modes, so run.sh is executable on Lambda. .next/cache is a link to /tmp (the only writable place).
const entries = files.map((path) => ({ name: relative(app, path).split(sep).join("/"), path }));
entries.push({ name: ".next/cache", link: "/tmp/next-cache" });
const parts = [];
const central = [];
let offset = 0;
for (const entry of entries) {
  const data = entry.link ? Buffer.from(entry.link) : readFileSync(entry.path);
  const executable = entry.name === "run.sh" || (!entry.link && (statSync(entry.path).mode & 0o111) !== 0 && process.platform !== "win32");
  const mode = entry.link ? 0o120777 : executable ? 0o100755 : 0o100644;
  const packed = entry.link ? data : deflateRawSync(data, { level: 9 });
  const method = entry.link ? 0 : 8;
  const name = Buffer.from(entry.name);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
  local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
  parts.push(local, name, packed);
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE((3 << 8) | 20, 4); header.writeUInt16LE(20, 6); header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(method, 10); header.writeUInt32LE(0, 12); header.writeUInt32LE(crc, 16); header.writeUInt32LE(packed.length, 20);
  header.writeUInt32LE(data.length, 24); header.writeUInt16LE(name.length, 28); header.writeUInt16LE(0, 30); header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34); header.writeUInt16LE(0, 36); header.writeUInt32LE((mode << 16) >>> 0, 38); header.writeUInt32LE(offset, 42);
  central.push(header, name);
  offset += local.length + name.length + packed.length;
}
const centralSize = central.reduce((sum, part) => sum + part.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
if (entries.length > 0xffff || offset > 0xffffffff) throw new Error("Package too large for a simple zip.");
const zip = join(out, "logiwise-lambda.zip");
writeFileSync(zip, Buffer.concat([...parts, ...central, end]));
const unzipped = files.reduce((sum, path) => sum + statSync(path).size, 0);
console.log(`Wrote ${relative(root, zip)}: ${entries.length} files, ${(statSync(zip).size / 1e6).toFixed(1)} MB zipped, ${(unzipped / 1e6).toFixed(1)} MB unzipped.`);
