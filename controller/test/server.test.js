// The API boundary (D4, D5, D9, D11) against a fixture root and fake podman.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createController, podmanReason } from '../server.js';
import { makeLabs } from './fixtures.js';

const root = join(mkdtempSync(join(tmpdir(), 'vlix-')), 'labs');
const { overrides } = makeLabs(root);
const spawned = [];
const spawnFn = (cmd, args) => {
  const child = new EventEmitter();
  child.pid = 1;
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  spawned.push({ cmd, args, child });
  return child;
};
const runFn = async () => JSON.stringify([{ Names: ['alp-web'], State: 'running', Status: 'Up', ExitCode: 0 }]);
let podmanCalls = 0;
let clock = Date.now();
const counted = async (cmd, args) => { if (args[0] === 'ps') podmanCalls++; return runFn(); };
const c = createController({ root, refreshS: 15, timeoutMs: 60_000, overrides, token: 'test-token', spawnFn, runFn: counted, now: () => clock });
await new Promise((ok) => c.server.listen(0, '127.0.0.1', ok));
const port = c.server.address().port;
after(() => c.server.close());

const auth = { authorization: 'Bearer test-token' };
const req = (path, { method = 'GET', headers = {}, body } = {}) =>
  fetch(`http://127.0.0.1:${port}${path}`, { method, headers, body });
const post = (path, headers = {}) => req(path, { method: 'POST', headers: { ...auth, 'content-type': 'application/json', ...headers }, body: '{}' });

test('healthz needs no token and says nothing about labs', async () => {
  const r = await req('/healthz');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

test('no token or a wrong token: 401', async () => {
  assert.equal((await req('/api/labs')).status, 401);
  assert.equal((await req('/api/labs', { headers: { authorization: 'Bearer nope' } })).status, 401);
  assert.equal((await req('/api/labs', { headers: { authorization: 'Bearer test-token-and-more' } })).status, 401);
});

test('an Origin header: 403, even with the token', async () => {
  const r = await req('/api/labs', { headers: { ...auth, origin: 'http://127.0.0.1:18850' } });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'forbidden-origin');
});

test('a foreign Host: 400', async () => {
  const { request } = await import('node:http');
  const status = await new Promise((ok) => {
    request({ host: '127.0.0.1', port, path: '/api/labs', headers: { ...auth, host: 'evil.example:80' } }, (res) => { res.resume(); ok(res.statusCode); }).end();
  });
  assert.equal(status, 400);
});

test('labs list: eligible labs with observed status, excluded with reasons', async () => {
  const j = await (await req('/api/labs', { headers: auth })).json();
  const alpha = j.labs.find((l) => l.id === 'alpha_lab');
  assert.equal(alpha.status, 'running');
  assert.equal(alpha.stale, false);
  assert.equal(j.labs.find((l) => l.id === 'bravo_lab').status, 'stopped');
  assert.ok(j.excluded.some((e) => e.id === 'vm_lab'));
  assert.ok(!JSON.stringify(j).includes('test-token'));
});

test('mutations: wrong content type 415, bad ids and actions 404', async () => {
  assert.equal((await post('/api/labs/alpha_lab/up', { 'content-type': 'text/plain' })).status, 415);
  for (const p of ['/api/labs/../up', '/api/labs/a;b/up', '/api/labs/alpha_lab/reset', '/api/labs/vm_lab/up', '/api/labs/nope/down', '/api/labs/%2e%2e/up']) {
    assert.equal((await post(p)).status, 404, p);
  }
  assert.equal(spawned.length, 0);
});

test('up runs make for the registered dir; a second one is refused with 409', async () => {
  const r = await post('/api/labs/bravo_lab/up');
  assert.equal(r.status, 202);
  assert.equal((await r.json()).operation.state, 'running');
  assert.deepEqual(spawned[0].args, ['-C', join(root, 'bravo_lab').replace(/^\/var\//, '/private/var/'), 'up', 'RUNTIME=podman']);
  const labs = await (await req('/api/labs', { headers: auth })).json();
  assert.equal(labs.labs.find((l) => l.id === 'bravo_lab').status, 'starting');
  // While make runs, a read older than 5 s asks podman again; a fresh one does not.
  const before = podmanCalls;
  clock += 6000;
  await req('/api/labs', { headers: auth });
  assert.equal(podmanCalls, before + 1, 'a look older than 5 s during an operation refreshes');
  clock += 1000;
  await req('/api/labs', { headers: auth });
  assert.equal(podmanCalls, before + 1, 'a look 1 s old is reused');
  const busy = await post('/api/labs/alpha_lab/down');
  assert.equal(busy.status, 409);
  assert.equal((await busy.json()).operation.lab, 'bravo_lab');
  spawned[0].child.stdout.end();
  spawned[0].child.emit('close', 1, null);
  const after = await (await req('/api/labs', { headers: auth })).json();
  assert.equal(after.labs.find((l) => l.id === 'bravo_lab').status, 'failed');
  assert.equal((await (await req('/api/operation', { headers: auth })).json()).operation.exitCode, 1);
});

test('a lab off longer than dormantDays is dormant; the answer carries the machine', async () => {
  const day = 86_400_000;
  const exited = (name, msAgo) => ({ Names: [name], State: 'exited', Status: 'Exited (0)', ExitCode: 0, ExitedAt: Math.round((Date.now() - msAgo) / 1000) });
  const fake = async (cmd, args) => (args[0] === 'info'
    ? JSON.stringify({ host: { memTotal: 8e9, memFree: 2e9 }, store: { graphRootAllocated: 100e9, graphRootUsed: 95e9 } })
    : JSON.stringify([exited('brv-app', 40 * day), exited('ech-app', 2 * day)]));
  const d = createController({ root, refreshS: 15, timeoutMs: 60_000, overrides, token: 't', spawnFn, runFn: fake, dormantDays: 32 });
  await d.refresh();
  await new Promise((ok) => d.server.listen(0, '127.0.0.1', ok));
  const r = await fetch(`http://127.0.0.1:${d.server.address().port}/api/labs`, { headers: { authorization: 'Bearer t' } });
  d.server.close();
  const body = await r.json();
  const lab = (id) => body.labs.find((l) => l.id === id);
  assert.equal(lab('bravo_lab').dormant, true);
  assert.equal(lab('echo_lab').dormant, false, 'two days off is not dormant');
  assert.equal(lab('alpha_lab').dormant, false, 'no containers, no last-up time, not dormant');
  assert.equal(lab('alpha_lab').lastUpAt, null);
  assert.ok(Date.now() - lab('echo_lab').lastUpAt < 2 * day + 5000);
  assert.equal(body.dormantDays, 32);
  assert.deepEqual(body.machine, { memTotal: 8e9, memFree: 2e9, diskTotal: 100e9, diskUsed: 95e9 });
});

test('podman fails once: one retry, the real status; keeps failing: unknown, never stopped', async () => {
  const ok = JSON.stringify([{ Names: ['alp-web'], State: 'running', Status: 'Up', ExitCode: 0 }]);
  const flaky = (failures) => { let n = 0; return async (cmd, args) => { if (args[0] === 'ps' && n++ < failures) throw new Error('no such container'); return ok; }; };
  const status = async (runFn) => {
    const d = createController({ root, refreshS: 15, timeoutMs: 60_000, overrides, token: 't', spawnFn, runFn, retryMs: 1 });
    await d.refresh();
    await new Promise((res) => d.server.listen(0, '127.0.0.1', res));
    const r = await fetch(`http://127.0.0.1:${d.server.address().port}/api/labs`, { headers: { authorization: 'Bearer t' } });
    d.server.close();
    return (await r.json()).labs.find((l) => l.id === 'alpha_lab').status;
  };
  assert.equal(await status(flaky(1)), 'running');
  assert.equal(await status(flaky(Infinity)), 'unknown');
});

test('a podman failure is logged by its reason, not its command line', () => {
  const long = Object.assign(new Error(`Command failed: podman ps ${'--filter name=^x- '.repeat(20)}`), { stderr: 'Error: no such container abc\n' });
  assert.equal(podmanReason(long), 'Error: no such container abc');
  assert.match(podmanReason(Object.assign(new Error('x'), { killed: true, signal: 'SIGTERM' })), /^timed out after 10 s \(SIGTERM\)$/);
});
