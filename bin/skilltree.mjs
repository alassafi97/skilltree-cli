#!/usr/bin/env node
// SkillTree CLI — sync your tree into Claude Code. skilltree.altari.ai
// Zero dependencies. Config lives at ~/.skilltree.json (token + api base).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";

const CONFIG = join(homedir(), ".skilltree.json");
const SKILLS_DIR = join(homedir(), ".claude", "skills");
const API = process.env.SKILLTREE_API || "https://skilltree.altari.ai";
const PKG = "npx github:alassafi97/skilltree-cli";

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
};
const die = (msg) => { console.error(c.red("✗ ") + msg); process.exit(1); };

function loadConfig() {
  try { return JSON.parse(readFileSync(CONFIG, "utf8")); } catch { return {}; }
}
function saveConfig(cfg) {
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
}
function tokenOrDie() {
  const t = loadConfig().token;
  if (!t) die(`not connected. Get your command from ${c.bold("skilltree.altari.ai/tree")} → Connect your machine`);
  return t;
}
async function api(path, opts = {}) {
  const token = tokenOrDie();
  let r;
  try {
    r = await fetch(API + path, { ...opts, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(opts.headers || {}) } });
  } catch {
    die("can't reach skilltree.altari.ai — check your connection");
  }
  if (r.status === 401) die(`your link expired. Reconnect from ${c.bold("skilltree.altari.ai/tree")}`);
  return r;
}
function writeSkill(slug, content) {
  const dir = join(SKILLS_DIR, slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), content);
}

const [cmd, arg] = process.argv.slice(2);

if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
  console.log(`
${c.bold("skilltree")} — your AI workforce, synced into Claude Code

  ${c.bold(`${PKG} link <token>`)}   connect this machine (get the command at skilltree.altari.ai/tree)
  ${c.bold(`${PKG} sync`)}           install every skill you own + your brain, pull new drops
  ${c.bold(`${PKG} add <slug>`)}     install one skill
  ${c.bold(`${PKG} ran <slug>`)}     log a run — lights the node on your tree
  ${c.bold(`${PKG} status`)}         what's installed here vs your tree

${c.dim("skilltree.altari.ai · a new skill drops every week")}
`);
  process.exit(0);
}

if (cmd === "link") {
  if (!arg || !arg.startsWith("st_")) die("usage: skilltree link st_xxxx (from skilltree.altari.ai/tree)");
  saveConfig({ ...loadConfig(), token: arg });
  const r = await api("/api/cli/manifest");
  if (!r.ok) die("that token didn't work — generate a fresh one on skilltree.altari.ai/tree");
  const m = await r.json();
  console.log(c.green("✓ ") + `connected as ${c.bold(m.member)} · ${m.skills.length} skills in your tree`);
  console.log(c.dim(`next: ${c.bold(`${PKG} sync`)}`));
  process.exit(0);
}

if (cmd === "sync") {
  const r = await api("/api/cli/manifest");
  if (!r.ok) die(`sync failed (${r.status})`);
  const m = await r.json();

  const sha = async (s) => {
    const { createHash } = await import("crypto");
    return createHash("sha256").update(s).digest("hex").slice(0, 16);
  };
  let installed = 0, updated = 0, kept = 0;
  for (const s of m.skills) {
    const file = join(SKILLS_DIR, s.slug, "SKILL.md");
    let state = "new";
    if (existsSync(file)) {
      state = (await sha(readFileSync(file, "utf8"))) === s.hash ? "same" : "changed";
    }
    if (state === "same") { kept++; continue; }
    const fr = await api(`/api/cli/skill?slug=${s.slug}`);
    if (!fr.ok) { console.log(c.yellow("! ") + `${s.slug} skipped (${fr.status})`); continue; }
    writeSkill(s.slug, await fr.text());
    if (state === "new") { installed++; console.log(c.green("+ ") + s.name + c.dim(` · ${s.dept ?? "skill"}`)); }
    else { updated++; console.log(c.yellow("↑ ") + s.name + c.dim(" · updated")); }
  }

  let brainLine = "";
  if (m.brain?.built) {
    const br = await api("/api/cli/brain");
    if (br.ok) { writeSkill("brain", await br.text()); brainLine = " · brain synced"; }
  } else {
    brainLine = c.dim(" · no brain yet — skilltree.altari.ai/brain (10 min, worth it)");
  }

  console.log(`\n${c.green("✓")} ${c.bold(`${installed} installed · ${updated} updated · ${kept} already current`)}${brainLine}`);
  console.log(c.dim("restart Claude Code (or /doctor) to pick up new skills."));
  console.log(c.dim(`when one runs: ${c.bold(`${PKG} ran <slug>`)} — lights it up on your tree`));
  if (m.nextDrop?.name) {
    const day = new Date(m.nextDrop.publishedAt).toLocaleDateString("en", { weekday: "long" });
    console.log(c.dim(`next drop: ${c.bold(m.nextDrop.name)} lands ${day} · vote on what ships after → skilltree.altari.ai/community`));
  }
  process.exit(0);
}

if (cmd === "add") {
  if (!arg) die("usage: skilltree add <slug>");
  const slug = arg.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const fr = await api(`/api/cli/skill?slug=${slug}`);
  if (fr.status === 404) die(`no skill called "${slug}" — browse the map at skilltree.altari.ai`);
  if (!fr.ok) die(`install failed (${fr.status})`);
  writeSkill(slug, await fr.text());
  console.log(c.green("✓ ") + `${slug} installed → ~/.claude/skills/${slug}/SKILL.md`);
  console.log(c.dim(`restart Claude Code, then type /${slug}`));
  process.exit(0);
}

if (cmd === "ran") {
  if (!arg) die("usage: skilltree ran <slug>");
  const slug = arg.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const r = await api("/api/cli/ran", { method: "POST", body: JSON.stringify({ slug }) });
  if (!r.ok) die(`couldn't log it (${r.status})`);
  const d = await r.json();
  console.log(d.firstRun
    ? c.green("✓ ") + `${slug} lit up on your tree 🌱 ${c.dim(`· ${d.ran}/${d.installed} skills run`)}`
    : c.green("✓ ") + `logged ${c.dim(`· ${d.ran}/${d.installed} skills run`)}`);
  process.exit(0);
}

if (cmd === "status") {
  const r = await api("/api/cli/manifest");
  if (!r.ok) die(`status failed (${r.status})`);
  const m = await r.json();
  const here = m.skills.filter((s) => existsSync(join(SKILLS_DIR, s.slug, "SKILL.md")));
  const ranCount = Object.values(m.installed).filter((n) => n > 0).length;
  console.log(`${c.bold(m.member)} · ${here.length}/${m.skills.length} skills on this machine · ${Object.keys(m.installed).length} on your tree · ${ranCount} run`);
  console.log(m.brain?.built ? c.green("brain: built") : c.yellow("brain: not built — skilltree.altari.ai/brain"));
  process.exit(0);
}

die(`unknown command "${cmd}" — try ${c.bold(`${PKG} help`)}`);
