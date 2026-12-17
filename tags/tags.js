#!/usr/bin/env node
// tags/tags.js: `make tags`. Reads each lab's docs, Terraform, Ansible, scripts and
// articles against config/tags.json and writes one tags block per lab into
// article/project_index.md. Reads an allowlist of text files only: never .env,
// state, licences, keys or dot-folders (.secrets, .terraform, .git, .claude).
import { execFileSync } from 'node:child_process';
import { lstat, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID_RE, tools } from '../controller/lib/discover.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXT = new Set(['.md', '.tf', '.hcl', '.yml', '.yaml', '.sentinel', '.conf', '.sh']);
const SKIP_DIRS = new Set(['node_modules', 'prompts', 'input', 'legacy', 'dist', 'vendor', 'secrets', 'certs', 'tls',
  'test-results', 'playwright-report', 'venv']);
// The index files themselves name every lab and every feature.
const SKIP_FILES = new Set(['project_index.md', 'lab_matrix.md']);
const MAX_BYTES = 512 * 1024;
const MAX_FILES = 4000;
const START = '<!-- tags -->';
const END = '<!-- /tags -->';

// Every allowlisted text file under dir: [{ rel, text }].
export async function readLab(dir) {
  const out = [];
  async function walk(d, rel, depth) {
    if (depth > 8 || out.length >= MAX_FILES) return;
    let names;
    try { names = await readdir(d); } catch { return; }
    for (const n of names.sort()) {
      if (n.startsWith('.') || n.startsWith('._')) continue;
      const p = join(d, n);
      const st = await lstat(p).catch(() => null);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(n)) await walk(p, rel ? `${rel}/${n}` : n, depth + 1); continue; }
      if (!st.isFile() || st.size > MAX_BYTES || SKIP_FILES.has(n)) continue;
      if (n !== 'Makefile' && !EXT.has(extname(n))) continue;
      out.push({ rel: rel ? `${rel}/${n}` : n, text: await readFile(p, 'utf8') });
    }
  }
  await walk(dir, '', 0);
  return out;
}

// { name: occurrences in the story files }, for names seen at least min times.
// Story files say what a lab is about: README, docs and articles, not the plumbing.
export const isStory = (rel) => /^(README\.md|(article|docs)\/.*\.md)$/.test(rel);

export function count(files, vocab, min) {
  const hits = {};
  for (const [name, def] of Object.entries(vocab)) {
    const res = def.patterns.map((p) => new RegExp(p, 'gi'));
    const n = files.reduce((t, f) => t + res.reduce((u, re) => u + (f.text.match(re)?.length ?? 0), 0), 0);
    if (n >= (def.min ?? min)) hits[name] = n;
  }
  return hits;
}

// Weight each count by how rare the tag is across labs (inverse document
// frequency), so the seal Vault and Keycloak every lab shares sink to the bottom.
export function weigh(hits, df, labCount) {
  const w = Object.entries(hits).map(([t, n]) => [t, n * Math.log((labCount + 1) / ((df[t] ?? 0) + 1))]);
  return Object.fromEntries(w.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
}

// The top angle, plus the runner-up when it scores at least half as much.
export function angles(featureHits, groups) {
  const s = Object.entries(groups)
    .map(([a, tags]) => [a, tags.reduce((t, tag) => t + (featureHits[tag] ?? 0), 0)])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  return s.filter(([, v], i) => i === 0 || (i === 1 && v >= s[0][1] / 2)).map(([a]) => a);
}

const cmpVer = (a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - Number(b.split('.')[i]), 0);

export function vaultVersion(files) {
  const re = /vault(?:-enterprise)?:(\d+\.\d+\.\d+)|VAULT_VERSION\s*[:=?]+\s*"?(\d+\.\d+\.\d+)/gi;
  const found = files.flatMap((f) => [...f.text.matchAll(re)].map((m) => m[1] ?? m[2]));
  return found.sort(cmpVer).at(-1) ?? null;
}

// Other labs this one names in its Markdown.
export function buildsOn(files, self, labNames) {
  const md = files.filter((f) => f.rel.endsWith('.md'));
  return labNames.filter((n) => n !== self && md.some((f) => new RegExp(`(?<![\\w-])${n}(?![\\w-])`).test(f.text)));
}

function gitDates(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'log', '--format=%ad', '--date=format:%d/%m/%Y'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const d = out.trim().split('\n').filter(Boolean);
    return d.length ? { first: d.at(-1), last: d[0] } : null;
  } catch { return null; }
}

// The main platforms: those with at least a quarter of the top count.
function mainOnes(hits) {
  const top = Math.max(0, ...Object.values(hits));
  return Object.entries(hits).filter(([, n]) => n >= top / 4).sort((a, b) => b[1] - a[1]).map(([p]) => p);
}

// One lab's raw facts; finish() turns its story counts into tags once every lab is counted.
export async function analyse(dir, lab, vocab, labNames) {
  const files = await readLab(dir);
  const story = count(files.filter((f) => isStory(f.rel)), vocab.features, vocab.min);
  return {
    // A small tool with a bare README: fall back to everything it has.
    hits: Object.keys(story).length ? story : count(files, vocab.features, vocab.min),
    platform: mainOnes(count(files, vocab.platforms, vocab.min)),
    tools: (await tools(dir, files.map((f) => f.text).join('\n'))).filter((t) => t !== 'vault'),
    vault: vaultVersion(files),
    buildsOn: buildsOn(files, lab, labNames),
    built: gitDates(dir),
  };
}

export function finish(facts, vocab, df, labCount) {
  const w = weigh(facts.hits, df, labCount);
  return { ...facts, tags: Object.keys(w).slice(0, 6), angle: angles(w, vocab.angles) };
}

export function docFreq(allFacts) {
  const df = {};
  for (const f of allFacts) for (const t of Object.keys(f.hits)) df[t] = (df[t] ?? 0) + 1;
  return df;
}

export function render(r, { keepAngle = false } = {}) {
  const parts = [`Tags: ${r.tags.length ? r.tags.map((t) => `#${t}`).join(' ') : '(none)'}`];
  if (!keepAngle && r.angle.length) parts.push(`Angle: ${r.angle.join(', ')}`);
  if (r.platform.length) parts.push(`Platform: ${r.platform.join(', ')}`);
  if (r.tools.length) parts.push(`Tools: ${r.tools.join(', ')}`);
  if (r.vault) parts.push(`Vault: ${r.vault}`);
  if (r.buildsOn.length) parts.push(`Mentions: ${r.buildsOn.join(', ')}`);
  if (r.built) parts.push(`Built: ${r.built.first} to ${r.built.last}`);
  return parts.join(' · ');
}

// Is there a hand-written Angle: line in this lab's entry (outside the tags block)?
export function hasManualAngle(index, lab) {
  const e = entry(index.split('\n'), lab);
  if (!e) return false;
  let inBlock = false;
  return index.split('\n').slice(e.start, e.end).some((l) => {
    if (l.trim() === START) inBlock = true;
    else if (l.trim() === END) inBlock = false;
    else if (!inBlock && /^\s*(?:-\s*)?Angle:/.test(l)) return true;
    return false;
  });
}

function entry(lines, lab) {
  const start = lines.findIndex((l) => l.trim() === `## ${lab}`);
  if (start < 0) return null;
  const next = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return { start, end: next < 0 ? lines.length : next };
}

// Put the block in the lab's entry: in place of the old block, else after the
// one-line date paragraph under the heading, else right under the heading.
// A lab with no entry gets a heading, in alphabetical order among the others.
export function upsert(index, lab, line) {
  const block = [START, line, END];
  const lines = index.split('\n');
  const e = entry(lines, lab);
  if (!e) {
    const at = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().localeCompare(lab) > 0);
    const add = [`## ${lab}`, '', ...block, ''];
    if (at < 0) {
      while (lines.length && lines.at(-1) === '') lines.pop();
      return [...lines, '', ...add].join('\n');
    }
    lines.splice(at, 0, ...add);
    return lines.join('\n');
  }
  const s = lines.findIndex((l, i) => i > e.start && i < e.end && l.trim() === START);
  const t = lines.findIndex((l, i) => i > s && i < e.end && l.trim() === END);
  if (s > 0 && t > s) { lines.splice(s, t - s + 1, ...block); return lines.join('\n'); }
  let i = e.start + 1;
  while (i < e.end && lines[i].trim() === '') i++;
  const dateLine = i < e.end && !lines[i].startsWith('-') && !lines[i].startsWith('#') && (lines[i + 1] ?? '').trim() === '';
  if (dateLine) lines.splice(i + 1, 0, '', ...block);
  else lines.splice(e.start + 1, 0, '', ...block);
  return lines.join('\n');
}

// Sibling folders that are projects: a README.md or an article/ folder.
export async function labs(root) {
  const out = [];
  for (const n of (await readdir(root)).sort()) {
    if (n.startsWith('.') || !ID_RE.test(n)) continue;
    const st = await lstat(join(root, n)).catch(() => null);
    if (!st?.isDirectory()) continue;
    const has = async (f) => !!(await lstat(join(root, n, f)).catch(() => null));
    if (await has('README.md') || await has('article')) out.push(n);
  }
  return out;
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1]; };
  const dry = argv.includes('--dry-run');
  const root = resolve(arg('--root') ?? join(HERE, '..', '..'));
  const indexPath = resolve(arg('--index') ?? join(HERE, '..', 'article', 'project_index.md'));
  const vocab = JSON.parse(await readFile(join(HERE, '..', 'config', 'tags.json'), 'utf8'));
  const names = await labs(root);
  const only = arg('--lab');
  if (only && !names.includes(only)) throw new Error(`no project named ${JSON.stringify(only)} under ${root}`);
  let index = await readFile(indexPath, 'utf8').catch(() => '# Project index\n');
  // Every lab is read, even with --lab: rarity is measured across all of them.
  const facts = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await analyse(join(root, n), n, vocab, names)])));
  const df = docFreq(Object.values(facts));
  for (const lab of only ? [only] : names) {
    const line = render(finish(facts[lab], vocab, df, names.length), { keepAngle: hasManualAngle(index, lab) });
    if (dry) console.log(`${lab}\n  ${line}`);
    else index = upsert(index, lab, line);
  }
  if (!dry) {
    await writeFile(indexPath, index.endsWith('\n') ? index : `${index}\n`);
    console.log(`tags: ${only ?? `${names.length} projects`} written to ${basename(dirname(indexPath))}/${basename(indexPath)}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error(`tags: ${err.message}`); process.exit(1); });
}
