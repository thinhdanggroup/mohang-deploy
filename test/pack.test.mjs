import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { buildPlan, render, makePack, redact, consentOk, parseZalo, parseEmail, envNames, LIMITS, MARK, main } from "../plugins/mohang-deploy/skills/mohang-deploy/pack.mjs";

// Fake keys are built at runtime so no key-shaped string sits in the repo (GitHub push protection, gitleaks).
const FAKE = {
  openai: "sk-" + "proj-" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6",
  gemini: "AI" + "za" + "SyD" + "x".repeat(32),
  envValue: "super-secret-" + "value-123",
  serviceJwt: jwt({ role: "service_role", iss: "supabase" }),
  anonJwt: jwt({ role: "anon", iss: "supabase" }),
};
function jwt(payload) {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b({ alg: "HS256", typ: "JWT" })}.${b(payload)}.${"s".repeat(43)}`;
}

/** A Lovable-style app with every planted hazard (mirrors PO fixture F-c). */
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "mohang-fx-"));
  mkdirSync(join(root, ".git"));
  writeFileSync(join(root, ".git", "config"), "[core]\n");
  writeFileSync(join(root, "package.json"), '{"name":"tra-sua","scripts":{"build":"vite build"}}\n');
  writeFileSync(join(root, ".env"), `VITE_SUPABASE_URL=https://x.supabase.co\nSUPABASE_SERVICE_ROLE_KEY=${FAKE.serviceJwt}\nexport GEMINI_API_KEY="${FAKE.envValue}"\nlowercase_name=1\n`);
  writeFileSync(join(root, ".env.local"), `OPENAI_API_KEY=${FAKE.envValue}\n`);
  writeFileSync(join(root, ".env.example"), "VITE_SUPABASE_URL=\nRESEND_API_KEY=\n");
  mkdirSync(join(root, "src", "config"), { recursive: true });
  writeFileSync(join(root, "src", "config.ts"), `export const OPENAI = "${FAKE.openai}";\nexport const GEMINI = '${FAKE.gemini}';\nexport const ANON = "${FAKE.anonJwt}";\nexport const ADMIN = "${FAKE.serviceJwt}";\n`);
  writeFileSync(join(root, "src", "App.tsx"), "export default function App() { return null }\n");
  mkdirSync(join(root, "node_modules", "react"), { recursive: true });
  writeFileSync(join(root, "node_modules", "react", "index.js"), "module.exports = {}\n");
  mkdirSync(join(root, "dist"));
  writeFileSync(join(root, "dist", "index.html"), "<html></html>");
  mkdirSync(join(root, "public"));
  writeFileSync(join(root, "public", "big.png"), Buffer.alloc(3 * 1024 * 1024, 1));
  writeFileSync(join(root, "public", "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]));
  writeFileSync(join(root, "server.pem"), "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n");
  writeFileSync(join(root, ".DS_Store"), "x");
  try { symlinkSync("/etc/passwd", join(root, "src", "passwd-link")); } catch {}
  return root;
}

const unpack = (pack) => {
  const lines = gunzipSync(pack).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { header: lines[0], files: lines.slice(1) };
};

test("planted .env: not packed, values never leave, names only", () => {
  const root = fixture();
  const plan = buildPlan(root);
  const paths = plan.files.map((f) => f.p);
  assert.ok(!paths.some((p) => p.startsWith(".env") && p !== ".env.example"));
  assert.ok(paths.includes(".env.example"), "an example with names only is sent");
  assert.deepEqual(plan.env, ["GEMINI_API_KEY", "OPENAI_API_KEY", "RESEND_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "VITE_SUPABASE_URL"]);
  const raw = gunzipSync(makePack(plan)).toString("utf8");
  assert.ok(!raw.includes(FAKE.envValue));
  const decoded = unpack(makePack(plan)).files.map((f) => Buffer.from(f.b64, "base64").toString("utf8")).join("\n");
  assert.ok(!decoded.includes(FAKE.envValue), "env values absent from every packed file");
  rmSync(root, { recursive: true, force: true });
});

test("planted key in src/: arrives redacted, location kept; anon key kept", () => {
  const root = fixture();
  const plan = buildPlan(root);
  const cfg = plan.files.find((f) => f.p === "src/config.ts");
  const text = cfg.data.toString("utf8");
  for (const k of [FAKE.openai, FAKE.gemini, FAKE.serviceJwt]) assert.ok(!text.includes(k), "key value removed");
  assert.ok(text.includes(FAKE.anonJwt), "Supabase anon key is public, kept");
  assert.ok(text.includes(`sk-p${MARK}openai__`), "first 4 + type kept");
  assert.ok(text.includes(`${MARK}jwt_service_role__`));
  assert.deepEqual(cfg.redactions.map((r) => [r.type, r.line]), [["gemini", 2], ["openai", 1], ["jwt_service_role", 4]]);
  const decoded = unpack(makePack(plan)).files.map((f) => Buffer.from(f.b64, "base64").toString("utf8")).join("\n");
  for (const k of [FAKE.openai, FAKE.gemini, FAKE.serviceJwt, FAKE.envValue]) assert.ok(!decoded.includes(k));
  assert.match(render(plan), /src\/config\.ts .* — có thể chứa khoá — đã che trước khi gửi/);
  rmSync(root, { recursive: true, force: true });
});

test("exclusions: deps, git, build, big, key files, junk, symlinks", () => {
  const root = fixture();
  const plan = buildPlan(root);
  const paths = plan.files.map((f) => f.p).sort();
  assert.deepEqual(paths, [".env.example", "package.json", "public/logo.png", "src/App.tsx", "src/config.ts"]);
  const why = Object.fromEntries(plan.left.map((l) => [l.p, l.why]));
  assert.equal(why["node_modules/"], "deps");
  assert.equal(why[".git/"], "git");
  assert.equal(why["dist/"], "build");
  assert.equal(why["public/big.png"], "big");
  assert.equal(why["server.pem"], "keyfile");
  assert.equal(why[".DS_Store"], "junk");
  assert.equal(why[".env"], "env");
  if (why["src/passwd-link"]) assert.equal(why["src/passwd-link"], "link");
  rmSync(root, { recursive: true, force: true });
});

test("pack format: header + per-file hash, sizes match, no absolute paths", () => {
  const root = fixture();
  const plan = buildPlan(root);
  const { header, files } = unpack(makePack(plan));
  assert.equal(header.mhpack, 1);
  assert.equal(header.plan, plan.hash);
  assert.equal(files.length, plan.files.length);
  for (const f of files) {
    assert.ok(!f.p.startsWith("/") && !f.p.includes("..") && !f.p.includes("\\"));
    assert.equal(Buffer.from(f.b64, "base64").length, f.size);
  }
  rmSync(root, { recursive: true, force: true });
});

test("plan hash changes when files change or are unticked", () => {
  const root = fixture();
  const a = buildPlan(root).hash;
  assert.notEqual(buildPlan(root, { exclude: ["src/config.ts"] }).hash, a);
  writeFileSync(join(root, "src", "App.tsx"), "changed\n");
  assert.notEqual(buildPlan(root).hash, a);
  rmSync(root, { recursive: true, force: true });
});

test("send refuses without exact consent and when the plan changed (nothing leaves)", async () => {
  const root = fixture();
  const hash = buildPlan(root).hash;
  const no = await main(["send", "--dir", root, "--plan", hash, "--consent", "Không", "--name", "A", "--zalo", "0912345678"]);
  assert.match(no, /Chưa gửi gì/);
  await assert.rejects(main(["send", "--dir", root, "--plan", "000000000000", "--consent", "Đồng ý", "--name", "A", "--zalo", "0912345678"]), /thay đổi/);
  rmSync(root, { recursive: true, force: true });
});

test("caps: total size and file count; home folder refused", () => {
  const root = mkdtempSync(join(tmpdir(), "mohang-cap-"));
  for (let i = 0; i < 11; i++) writeFileSync(join(root, `f${i}.bin`), Buffer.alloc(LIMITS.fileBytes - 1, 1));
  assert.throws(() => buildPlan(root), /lớn quá .* giới hạn 20 MB/);
  rmSync(root, { recursive: true, force: true });
  assert.throws(() => buildPlan(homedir()), /thư mục cá nhân/);
});

test("list is grouped and capped at 60 lines, full list on request", () => {
  const root = mkdtempSync(join(tmpdir(), "mohang-list-"));
  mkdirSync(join(root, "src"));
  for (let i = 0; i < 120; i++) writeFileSync(join(root, "src", `c${i}.ts`), `export const x${i} = ${i}\n`);
  const plan = buildPlan(root);
  const short = render(plan);
  assert.ok(short.split("\n").filter((l) => /^ {2}src\//.test(l)).length <= LIMITS.listLines);
  assert.match(short, /…và \d+ tệp nữa trong thư mục src\//);
  assert.match(short, /xem hết danh sách/);
  assert.equal(render(plan, { full: true }).split("\n").filter((l) => /^ {2}src\//.test(l)).length, 120);
  assert.ok(short.startsWith("Tóm tắt"), "summary first");
  assert.ok(!/biến môi trường/.test(short), "no jargon (PO U2)");
  rmSync(root, { recursive: true, force: true });
});

test("consent accepts only Đồng ý / dong y", () => {
  for (const s of ["Đồng ý", "đồng ý", "DONG Y", " dong y "]) assert.ok(consentOk(s), s);
  for (const s of ["ok", "có", "yes", "Đồng ý gửi", "", undefined]) assert.ok(!consentOk(s), String(s));
});

test("contact: Zalo required (VN mobile, +84 ok); email optional", () => {
  assert.equal(parseZalo("0912 345 678"), "0912345678");
  assert.equal(parseZalo("+84 912 345 678"), "0912345678");
  assert.equal(parseZalo("0212345678"), null);
  assert.equal(parseZalo("12345"), null);
  assert.equal(parseEmail("A@B.vn"), "a@b.vn");
  assert.equal(parseEmail(""), "");
  assert.equal(parseEmail("nope"), null);
});

test("env names: uppercase identifiers only, values discarded", () => {
  assert.deepEqual([...envNames("A_B=1\nexport C=\"x\"\nlower=2\n# D=3\nE F=4\n")], ["A_B", "C"]);
});

test("redact: private key block and every family", () => {
  const pk = "-----BEGIN RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----";
  const r = redact(`a\n${pk}\n`);
  assert.ok(!r.text.includes("MIIB"));
  assert.deepEqual(r.found, [{ type: "private-key", line: 2 }]);
  assert.equal(redact("const x = 'not a key';").found.length, 0);
});
