#!/usr/bin/env node
// mohang-deploy: package an app folder for a Mở Hàng check. Zero dependencies (Node ≥ 18).
//   node pack.mjs plan   [--dir D] [--exclude a,b] [--full] [--json]
//   node pack.mjs send   --plan H --consent "Đồng ý" --name N --zalo Z [--email E] --tool T [--domain D] [--dir D] [--exclude a,b]
//   node pack.mjs status [--id YC-XXXXX]
//   node pack.mjs delete [--id YC-XXXXX]
// It reads files, masks keys in memory, and makes HTTPS calls to the Mở Hàng API. It runs no other program.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync, realpathSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { homedir } from "node:os";
import { join, relative, sep, resolve, dirname, parse as parsePath } from "node:path";
import { fileURLToPath } from "node:url";

export const PROTOCOL = 1;
export const CONSENT_VERSION = "c1";
export const LIMITS = { fileBytes: 2 * 1024 * 1024, totalBytes: 20 * 1024 * 1024, files: 3000, packBytes: 25 * 1024 * 1024, listLines: 60 };
const API = (process.env.MOHANG_API || "https://mohang.vercel.app").replace(/\/+$/, "");

// ---------- exclusion rules (mirrored by the server) ----------
const DIR_RULES = [
  [/^(node_modules|bower_components|\.pnpm-store|vendor\/bundle|\.venv|venv|__pycache__)$/, "deps"],
  [/^\.git$/, "git"],
  [/^(dist|build|\.next|out|\.vercel|\.output|\.turbo|\.cache|coverage|\.nuxt|\.svelte-kit|\.parcel-cache|\.expo|\.temp)$/, "build"],
];
const FILE_RULES = [
  [/^\.env(\..*)?$/, "env"],
  [/(\.pem|\.key|\.p12|\.pfx|\.keystore|\.jks)$/i, "keyfile"],
  [/^(id_rsa|id_ed25519|id_ecdsa|id_dsa)(\.pub)?$/, "keyfile"],
  [/^(\.npmrc|\.netrc|\.pypirc|\.git-credentials)$/, "keyfile"],
  [/(credentials|service[-_]?account).*\.json$/i, "keyfile"],
  [/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/, "junk"],
];
export const REASON_VI = {
  deps: "thư viện tải về (tự cài lại được)",
  git: "lịch sử sửa đổi",
  build: "bản dựng tạm",
  env: "tệp .env (chứa khoá, mật khẩu)",
  keyfile: "tệp khoá / chứng chỉ",
  junk: "tệp rác của hệ điều hành",
  big: "tệp lớn hơn 2 MB",
  link: "đường tắt (symlink)",
  other: "tệp đặc biệt",
  user: "bạn đã bỏ chọn",
};

// ---------- secret detection (high-confidence families only; keeps code parseable) ----------
const SECRET_RULES = [
  ["gemini", /AIza[0-9A-Za-z_-]{30,}/g],
  ["anthropic", /sk-ant-[A-Za-z0-9_-]{16,}/g],
  ["openai", /sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ["supabase-secret", /sb_secret_[A-Za-z0-9_-]{12,}/g],
  ["stripe", /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ["stripe-webhook", /whsec_[A-Za-z0-9]{16,}/g],
  ["mohang", /mh_(?:sk|wh|cb)_[A-Za-z0-9_-]{16,}/g],
  ["github", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}/g],
  ["telegram", /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g],
  ["aws", /\bAKIA[0-9A-Z]{16}\b/g],
  ["jwt", /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
];
const PRIVATE_KEY = /-----BEGIN ((?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY)-----[\s\S]*?-----END \1-----/g;
export const MARK = "__MOHANG_REDACTED_";

function jwtRole(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/** Masks key values in text. Keeps first 4 + last 3 characters and the type, so the report can still point at it. */
export function redact(text) {
  const found = [];
  const lineOf = (idx) => text.slice(0, idx).split("\n").length;
  let out = text.replace(PRIVATE_KEY, (m, kind, idx) => {
    found.push({ type: "private-key", line: lineOf(idx) });
    return `-----BEGIN ${kind}-----${MARK}private_key__-----END ${kind}-----`;
  });
  for (const [type, re] of SECRET_RULES) {
    out = out.replace(re, (m, ...rest) => {
      const idx = rest[rest.length - 2];
      let t = type;
      if (type === "jwt") {
        const role = jwtRole(m);
        if (role === "anon") return m; // Supabase anon keys are public by design
        t = role ? `jwt_${role.replace(/[^a-z_]/gi, "")}` : "jwt";
      }
      found.push({ type: t, line: lineOf(typeof idx === "number" ? idx : 0) });
      return `${m.slice(0, 4)}${MARK}${t.replace(/-/g, "_")}__${m.slice(-3)}`;
    });
  }
  return { text: out, found };
}

// ---------- plan ----------
const isText = (buf) => !buf.subarray(0, 8192).includes(0);
const sha = (b) => createHash("sha256").update(b).digest("hex");

export function envNames(content) {
  const names = new Set();
  for (const line of content.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && /^[A-Z_][A-Z0-9_]{0,63}$/.test(m[1])) names.add(m[1]);
  }
  return names;
}
const exampleHasValues = (content) =>
  content.split(/\r?\n/).some((l) => {
    const m = /^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.*)$/.exec(l);
    return m && m[1].replace(/^["']|["']$/g, "").trim() !== "";
  });

export class PlanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function findRoot(start) {
  let d = resolve(start);
  for (;;) {
    if (existsSync(join(d, ".git"))) return d;
    const up = dirname(d);
    if (up === d) return resolve(start);
    d = up;
  }
}

export function buildPlan(dir, { exclude = [] } = {}) {
  const root = realpathSync(findRoot(dir));
  const home = realpathSync(homedir());
  if (root === parsePath(root).root) throw new PlanError("root", "Không thể gửi cả ổ đĩa. Mở đúng thư mục app trong Claude Code rồi gõ lại.");
  if (root === home)
    throw new PlanError("home", "Bạn đang mở thư mục cá nhân, không phải thư mục app. Mở đúng thư mục app trong Claude Code rồi gõ lại.");
  const userEx = new Set(exclude.map((p) => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "")).filter(Boolean));
  const files = [];
  const left = [];
  const env = new Set();
  const walk = (abs) => {
    for (const name of readdirSync(abs).sort()) {
      const full = join(abs, name);
      const rel = relative(root, full).split(sep).join("/");
      const st = lstatSync(full);
      if (st.isSymbolicLink()) { left.push({ p: rel, why: "link" }); continue; }
      if (st.isDirectory()) {
        const rule = DIR_RULES.find(([re]) => re.test(name) || re.test(rel));
        if (rule) { left.push({ p: rel + "/", why: rule[1] }); continue; }
        if (userEx.has(rel)) { left.push({ p: rel + "/", why: "user" }); continue; }
        walk(full);
        continue;
      }
      if (!st.isFile()) { left.push({ p: rel, why: "other" }); continue; }
      if (/^\.env(\..*)?$/.test(name)) {
        const content = readFileSync(full, "utf8");
        for (const n of envNames(content)) env.add(n);
        if (/^\.env\.(example|sample|template)$/.test(name) && !exampleHasValues(content)) {
          // an example file with names only is safe to send
        } else { left.push({ p: rel, why: "env" }); continue; }
      } else {
        const rule = FILE_RULES.find(([re]) => re.test(name));
        if (rule) { left.push({ p: rel, why: rule[1] }); continue; }
      }
      if (userEx.has(rel)) { left.push({ p: rel, why: "user" }); continue; }
      if (st.size > LIMITS.fileBytes) { left.push({ p: rel, why: "big", size: st.size }); continue; }
      let buf = readFileSync(full);
      let redactions = [];
      if (isText(buf)) {
        const r = redact(buf.toString("utf8"));
        if (r.found.length) { buf = Buffer.from(r.text, "utf8"); redactions = r.found; }
      }
      files.push({ p: rel, size: buf.length, sha256: sha(buf), redactions, data: buf });
    }
  };
  walk(root);
  const total = files.reduce((s, f) => s + f.size, 0);
  const envList = [...env].sort();
  const hash = sha(JSON.stringify({ v: PROTOCOL, f: files.map((f) => [f.p, f.size, f.sha256]), e: envList, x: [...userEx].sort() })).slice(0, 12);
  const plan = { root, files, left, env: envList, total, hash };
  if (files.length > LIMITS.files)
    throw Object.assign(new PlanError("cap-files", `Thư mục này có quá nhiều tệp (${files.length} tệp, giới hạn ${LIMITS.files}). Thường do có thư mục dữ liệu hoặc ảnh. Bạn có thể xoá bớt rồi gõ lại lệnh, hoặc nhắn Zalo Mở Hàng để gửi cách khác.`), { plan });
  if (total > LIMITS.totalBytes)
    throw Object.assign(new PlanError("cap-bytes", `Thư mục này lớn quá (${mb(total)} MB, giới hạn 20 MB). Thường do có ảnh/video lớn hoặc thư mục dữ liệu. Bạn có thể xoá bớt tệp lớn rồi gõ lại lệnh, hoặc nhắn Zalo Mở Hàng để gửi cách khác.`), { plan });
  return plan;
}

const mb = (n) => (n / 1024 / 1024).toFixed(1).replace(".", ",");
const human = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${mb(n)} MB`);

export function summary(plan) {
  const keys = plan.files.reduce((s, f) => s + f.redactions.length, 0);
  return [
    `• Sẽ gửi: ${plan.files.length} tệp, tổng ${human(plan.total)}`,
    `• Bỏ ra, không gửi: ${plan.left.length} mục (thư viện, lịch sử sửa đổi, tệp .env…)`,
    `• Khoá đã che trước khi gửi: ${keys}${keys ? ` (trong ${plan.files.filter((f) => f.redactions.length).length} tệp)` : ""}`,
    `• Biến cài đặt (khoá, mật khẩu kết nối) tìm thấy: ${plan.env.length} — chỉ gửi tên, không gửi giá trị`,
  ];
}

export function render(plan, { full = false } = {}) {
  const out = ["Tóm tắt", ...summary(plan), ""];
  out.push(full ? "Danh sách đầy đủ các tệp sẽ gửi:" : "Các tệp sẽ gửi (theo thư mục):");
  const groups = new Map();
  for (const f of plan.files) {
    const g = f.p.includes("/") ? f.p.split("/")[0] + "/" : "(thư mục gốc)";
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(f);
  }
  let budget = full ? Infinity : LIMITS.listLines;
  const line = (f) => `  ${f.p} (${f.size < 1024 ? f.size + " B" : Math.round(f.size / 1024) + " KB"})${f.redactions.length ? " — có thể chứa khoá — đã che trước khi gửi" : ""}`;
  for (const [g, list] of groups) {
    if (budget <= 1) { out.push(`  …và ${list.length} tệp nữa trong thư mục ${g}`); continue; }
    // keep files with masked keys visible first
    const sorted = [...list.filter((f) => f.redactions.length), ...list.filter((f) => !f.redactions.length)];
    const show = sorted.slice(0, Math.max(0, budget - 1));
    for (const f of show) out.push(line(f));
    budget -= show.length;
    if (show.length < list.length) { out.push(`  …và ${list.length - show.length} tệp nữa trong thư mục ${g}`); budget -= 1; }
  }
  if (!full && plan.files.length > LIMITS.listLines) out.push("", 'Gõ "xem hết danh sách" để xem từng tệp.');
  if (plan.left.length) {
    out.push("", "Không gửi:");
    const by = new Map();
    for (const l of plan.left) by.set(l.why, [...(by.get(l.why) ?? []), l.p]);
    for (const [why, ps] of by) out.push(`  ${REASON_VI[why]}: ${ps.slice(0, 5).join(", ")}${ps.length > 5 ? ` …(+${ps.length - 5})` : ""}`);
  }
  if (plan.env.length) {
    out.push("", `Biến cài đặt (khoá, mật khẩu kết nối) — chỉ gửi tên: ${plan.env.join(", ")}`);
    out.push("Giá trị các biến này KHÔNG được gửi. Khi bạn đặt dịch vụ, Mở Hàng gửi bạn một form bảo mật để nhập.");
  }
  out.push("", ...summary(plan), "", `Mã kế hoạch: ${plan.hash}`);
  return out.join("\n");
}

// ---------- pack ----------
export function makePack(plan) {
  const lines = [JSON.stringify({ mhpack: PROTOCOL, plan: plan.hash, files: plan.files.length, bytes: plan.total, env_names: plan.env })];
  for (const f of plan.files) lines.push(JSON.stringify({ p: f.p, size: f.size, sha256: f.sha256, b64: f.data.toString("base64") }));
  return gzipSync(Buffer.from(lines.join("\n") + "\n", "utf8"), { level: 9 });
}

// ---------- consent, contact ----------
export const consentOk = (s) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").trim().toLowerCase() === "dong y";

export function parseZalo(raw) {
  let d = (raw ?? "").trim().replace(/[\s.()-]/g, "");
  if (d.startsWith("+84")) d = "0" + d.slice(3);
  else if (d.startsWith("84") && d.length === 11) d = "0" + d.slice(2);
  return /^0[35789]\d{8}$/.test(d) ? d : null;
}
export function parseEmail(raw) {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? s : null;
}

// ---------- local request store (~/.mohang/requests.json, mode 600) ----------
const STORE = join(homedir(), ".mohang", "requests.json");
const readStore = () => { try { return JSON.parse(readFileSync(STORE, "utf8")); } catch { return []; } };
function saveRequest(r) {
  mkdirSync(dirname(STORE), { recursive: true, mode: 0o700 });
  writeFileSync(STORE, JSON.stringify([...readStore().filter((x) => x.id !== r.id), r], null, 2), { mode: 0o600 });
  try { chmodSync(STORE, 0o600); } catch {}
}
function pick(id) {
  const all = readStore();
  const r = id ? all.find((x) => x.id.toUpperCase() === id.toUpperCase()) : all[all.length - 1];
  if (!r) throw new PlanError("no-request", id ? `Không tìm thấy yêu cầu ${id} trên máy này.` : "Máy này chưa gửi yêu cầu nào cho Mở Hàng.");
  return r;
}

async function api(method, path, body, base = API) {
  const res = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new PlanError(`http-${res.status}`, json.message_vi || json.error || `Máy chủ Mở Hàng trả lỗi ${res.status}. Bạn thử lại sau ít phút, hoặc nhắn Zalo Mở Hàng.`);
  return json;
}

// ---------- CLI ----------
function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true; o[k] = v; } else o._.push(a);
  }
  return o;
}

export async function main(argv) {
  const o = args(argv);
  const cmd = o._[0];
  const exclude = typeof o.exclude === "string" ? o.exclude.split(",") : [];
  const dir = typeof o.dir === "string" ? o.dir : process.cwd();
  if (cmd === "plan") {
    const plan = buildPlan(dir, { exclude });
    if (o.json) return JSON.stringify({ hash: plan.hash, files: plan.files.map(({ data, ...f }) => f), left: plan.left, env: plan.env, total: plan.total });
    return render(plan, { full: !!o.full });
  }
  if (cmd === "send") {
    if (!consentOk(o.consent)) return "Chưa gửi gì: cần bạn gõ đúng \"Đồng ý\". Không có gì rời khỏi máy bạn.";
    const zalo = parseZalo(typeof o.zalo === "string" ? o.zalo : "");
    if (!zalo) throw new PlanError("zalo", "Số Zalo cần 10 chữ số, bắt đầu bằng 0.");
    const email = parseEmail(typeof o.email === "string" ? o.email : "");
    if (email === null) throw new PlanError("email", "Email chưa đúng. Không có email thì để trống.");
    const contact = email ? { zalo, email } : { zalo };
    if (typeof o.name !== "string" || !o.name.trim()) throw new PlanError("name", "Cần tên của bạn.");
    const plan = buildPlan(dir, { exclude });
    if (plan.hash !== o.plan) throw new PlanError("plan-changed", "Danh sách tệp đã thay đổi so với lúc bạn xem. Mình cho bạn xem lại danh sách mới trước khi gửi.");
    const pack = makePack(plan);
    if (pack.length > LIMITS.packBytes) throw new PlanError("cap-pack", "Gói mã nguồn lớn quá (trên 25 MB sau khi nén). Nhắn Zalo Mở Hàng để gửi cách khác.");
    const created = await api("POST", "/api/v1/requests", {
      protocol: PROTOCOL,
      name: o.name.trim().slice(0, 120),
      contact,
      source_tool: typeof o.tool === "string" ? o.tool.slice(0, 40) : "Claude Code",
      domain: typeof o.domain === "string" && o.domain.trim() ? o.domain.trim().toLowerCase().slice(0, 253) : null,
      consent: { accepted: true, version: CONSENT_VERSION },
      manifest: {
        files: plan.files.map((f) => ({ p: f.p, size: f.size, sha256: f.sha256 })),
        total_bytes: plan.total,
        env_names: plan.env,
        plan_hash: plan.hash,
        redactions: plan.files.flatMap((f) => f.redactions.map((r) => ({ p: f.p, ...r }))),
      },
      pack: { bytes: pack.length, sha256: sha(pack) },
    });
    const up = await fetch(created.upload.url, { method: "PUT", headers: { "content-type": "application/gzip" }, body: pack });
    if (!up.ok) throw new PlanError("upload", "Tải mã nguồn lên chưa được. Bạn gõ lại \"deploy lên Mở Hàng\" sau ít phút.");
    saveRequest({ id: created.id, token: created.status_token, status_url: created.status_url, api: API, at: new Date().toISOString() });
    await api("POST", `/api/v1/requests/${encodeURIComponent(created.id)}/submit`, { status_token: created.status_token });
    return `Đã gửi xong. Mã yêu cầu: ${created.id}. Xem trạng thái: ${created.status_url}. Trong 1 ngày làm việc, Mở Hàng nhắn Zalo/email cho bạn kèm báo cáo kiểm tra. Báo giá (nếu bạn cần làm tiếp) gửi sau khi bạn đọc báo cáo.`;
  }
  if (cmd === "status") {
    const r = pick(typeof o.id === "string" ? o.id : null);
    const s = await api("GET", `/api/v1/requests/${encodeURIComponent(r.id)}?t=${encodeURIComponent(r.token)}`, undefined, r.api || API);
    return `${r.id}: ${s.message_vi}`;
  }
  if (cmd === "delete") {
    const r = pick(typeof o.id === "string" ? o.id : null);
    const s = await api("DELETE", `/api/v1/requests/${encodeURIComponent(r.id)}?t=${encodeURIComponent(r.token)}`, undefined, r.api || API);
    return `${r.id}: ${s.message_vi}`;
  }
  return "Lệnh: plan | send | status | delete";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [major] = process.versions.node.split(".").map(Number);
  if (major < 18) {
    console.log("Máy bạn có Node.js cũ quá — tải bản LTS ở nodejs.org, cài xong mở lại Claude Code rồi gõ lại 'deploy lên Mở Hàng'.");
    process.exit(2);
  }
  main(process.argv.slice(2)).then(
    (out) => console.log(out),
    (e) => {
      console.log(e instanceof PlanError ? e.message : "Có lỗi khi đóng gói. Bạn nhắn Zalo Mở Hàng kèm ảnh chụp màn hình này.");
      if (!(e instanceof PlanError)) console.error(String(e?.stack ?? e).split("\n")[0]);
      process.exit(1);
    },
  );
}
