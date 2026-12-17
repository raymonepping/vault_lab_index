import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLab, count, weigh, angles, vaultVersion, buildsOn, upsert, hasManualAngle, labs } from './tags.js';

const root = mkdtempSync(join(tmpdir(), 'vlix-tags-'));
const put = (rel, text) => { const p = join(root, rel); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, text); };
put('alpha/README.md', 'PKI lab. See beta_lab. pki pki');
put('alpha/article/01.md', 'Issuing from PKI.');
put('alpha/main.tf', 'image = "hashicorp/vault-enterprise:2.2.1-ent"');
put('alpha/.env', 'pki kmip VAULT_VERSION=9.9.9');
put('alpha/.secrets/x.md', 'kmip kmip kmip');
put('alpha/node_modules/x/README.md', 'kmip kmip kmip');
put('alpha/terraform.tfstate', 'kmip');
put('beta_lab/README.md', 'transit');
put('not_a_lab/notes.txt', 'x');

const vocab = { pki: { patterns: ['\\bpki\\b'] }, kmip: { patterns: ['\\bkmip\\b'] }, transit: { patterns: ['\\btransit\\b'], min: 1 } };

test('reads the allowlist only: no .env, dot-folders, node_modules or state', async () => {
  const files = await readLab(join(root, 'alpha'));
  assert.deepEqual(files.map((f) => f.rel), ['README.md', 'article/01.md', 'main.tf']);
  assert.equal(vaultVersion(files), '2.2.1');
});

test('counts occurrences against each min', async () => {
  const files = await readLab(join(root, 'alpha'));
  assert.deepEqual(count(files, vocab, 2), { pki: 4 });
});

test('a tag every lab has weighs nothing; a rare one leads', () => {
  const w = weigh({ seal: 50, pki: 4 }, { seal: 3, pki: 1 }, 3);
  assert.deepEqual(Object.keys(w), ['pki']);
  assert.deepEqual(angles({ pki: 4, kmip: 3, oidc: 2 }, { crypto: ['pki', 'kmip'], identity: ['oidc'] }), ['crypto']);
  assert.deepEqual(angles({ pki: 4, oidc: 3 }, { crypto: ['pki'], identity: ['oidc'] }), ['crypto', 'identity']);
});

test('mentions other labs by exact name, not itself', async () => {
  const files = await readLab(join(root, 'alpha'));
  assert.deepEqual(buildsOn(files, 'alpha', ['alpha', 'beta', 'beta_lab']), ['beta_lab']);
  assert.deepEqual(await labs(root), ['alpha', 'beta_lab']);
});

test('upsert: after the date line, then in place; new labs in order', () => {
  const start = '# Project index\n\n## beta\n\n17/12/2026 · 12:21 CET\n\n- one line.\n';
  const once = upsert(start, 'beta', 'Tags: #a');
  assert.equal(once, '# Project index\n\n## beta\n\n17/12/2026 · 12:21 CET\n\n<!-- tags -->\nTags: #a\n<!-- /tags -->\n\n- one line.\n');
  const twice = upsert(once, 'beta', 'Tags: #b');
  assert.equal(twice, once.replace('#a', '#b'));
  const added = upsert(upsert(twice, 'alpha', 'Tags: #c'), 'gamma', 'Tags: #d');
  assert.deepEqual(added.split('\n').filter((l) => l.startsWith('## ')), ['## alpha', '## beta', '## gamma']);
  assert.match(upsert('## x\n\n- a line\n', 'x', 'Tags: #e'), /^## x\n\n<!-- tags -->\nTags: #e\n<!-- \/tags -->\n\n- a line\n$/);
});

test('a hand-written Angle line is kept; the generated one is not', () => {
  const idx = '## a\n\n<!-- tags -->\nTags: #x · Angle: crypto\n<!-- /tags -->\n\nAngle: governance first\n\n## b\n\n<!-- tags -->\nTags: · Angle: identity\n<!-- /tags -->\n';
  assert.equal(hasManualAngle(idx, 'a'), true);
  assert.equal(hasManualAngle(idx, 'b'), false);
});
