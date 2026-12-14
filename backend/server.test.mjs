import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp, taipeiPeriods } from './server.mjs';
import { spinResult } from '../v2/game.js';

test('two-symbol matches retain pity, and the fourth consecutive opportunity guarantees a triple', () => {
  let misses = 0;
  for (let spin = 0; spin < 3; spin++) {
    const result = spinResult(misses, () => .5);
    assert.equal(result.prize, 100);
    misses = result.misses;
    assert.equal(misses, spin + 1);
  }
  assert.deepEqual(spinResult(misses, () => .9), { values: [2, 2, 2], prize: 1000, misses: 0 });
  const outcomes = [.319999, .32, .75];
  assert.equal(spinResult(0, () => outcomes.shift()).prize, 500);
  assert.equal(spinResult(0, () => outcomes.shift()).misses, 1);
});

test('Taipei Sunday rolls into Monday at 16:00 UTC', () => {
  const sunday = Date.parse('2027-02-28T15:59:59Z');
  const monday = sunday + 1000;
  assert.equal(new Date(taipeiPeriods(sunday).week[0]).toISOString(), '2027-02-21T16:00:00.000Z');
  assert.equal(taipeiPeriods(monday).week[0], monday);
  assert.equal(taipeiPeriods(monday).today[0], monday);
});

test('independent clients share real SQLite records, with protected management and persistent limits', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'sports2027-'));
  const filename = join(folder, 'data.sqlite');
  const pin = String(randomInt(1000, 10000));
  const invalid = pin === '9900' ? '9990' : '9900';
  const site = 'https://example.test';
  let now = Date.parse('2027-02-28T15:59:59Z');
  let server, base;
  async function launch() {
    server = createApp({ filename, pin, origin: site, clock: () => now });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api';
  }
  const close = () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  const makeClient = () => async (path, method = 'GET', data, token, origin = site) => {
    const headers = { origin };
    if (data) headers['content-type'] = 'application/json';
    if (token) headers.authorization = 'Bearer ' + token;
    const response = await fetch(base + path, { method, headers, body: data ? JSON.stringify(data) : undefined });
    return { status: response.status, body: await response.json(), headers: response.headers };
  };
  try {
    await launch();
    const first = makeClient();
    const second = makeClient();
    assert.equal((await first('/settings')).body.url, '');
    assert.equal((await first('/settings', 'PUT', { url: 'https://example.test/signup' })).status, 401);
    assert.equal((await second('/admin')).status, 401);
    assert.equal((await second('/settings', 'GET', undefined, undefined, 'https://other.test')).status, 403);
    const record = { name: '  測試成員  ', minutes: 25, requestId: randomUUID() };
    assert.equal((await first('/exercise', 'POST', record)).status, 200);
    assert.equal((await first('/exercise', 'POST', record)).status, 200);
    now += 1000;
    assert.equal((await second('/exercise', 'POST', { ...record, name: '測試成員', minutes: 35, requestId: randomUUID() })).status, 200);
    assert.equal((await second('/personal?name=' + encodeURIComponent('測試成員'))).body.minutes, 60);
    assert.equal((await second('/ranking?period=today')).body[0].minutes, 35);
    assert.equal((await second('/ranking?period=week')).body[0].minutes, 35);
    assert.equal((await second('/ranking?period=all')).body[0].minutes, 60);
    assert.equal((await first('/exercise', 'POST', { ...record, minutes: 301, requestId: randomUUID() })).status, 400);
    const post = { name: '測試成員', message: '測試留言', requestId: randomUUID() };
    await first('/wall', 'POST', post);
    const id = (await second('/wall')).body[0].id;
    const like = { id, voter: randomUUID(), liked: true };
    await first('/like', 'PUT', like);
    await first('/like', 'PUT', like);
    assert.equal((await second('/wall')).body[0].likes, 1);
    assert.equal((await first('/admin/wall', 'PATCH', { id, hidden: true })).status, 401);
    const login = await first('/login', 'POST', { pin });
    const { token } = login.body;
    assert.equal(login.status, 200);
    assert.equal((await first('/settings', 'PUT', { url: 'javascript:alert(1)' }, token)).status, 400);
    await first('/settings', 'PUT', { url: 'https://example.test/signup' }, token);
    assert.equal((await second('/settings')).body.url, 'https://example.test/signup');
    await first('/admin/wall', 'PATCH', { id, hidden: true }, token);
    assert.equal((await second('/wall')).body.length, 0);
    await first('/admin/wall', 'PATCH', { id, hidden: false }, token);
    assert.equal((await second('/wall')).body.length, 1);
    await first('/admin/wall', 'DELETE', { id }, token);
    assert.equal((await second('/wall')).body.length, 0);
    await first('/admin/exercise', 'PATCH', { id: record.requestId, minutes: 40 }, token);
    assert.equal((await second('/ranking?period=all')).body[0].minutes, 75);
    assert.equal((await first('/admin', 'GET', undefined, token)).body.people, 1);
    assert.equal((await first('/logout', 'POST', undefined, token)).status, 200);
    assert.equal((await first('/admin', 'GET', undefined, token)).status, 401);
    for (let attempt = 0; attempt < 4; attempt++) assert.equal((await second('/login', 'POST', { pin: invalid })).status, 401);
    assert.equal((await second('/login', 'POST', { pin })).status, 429);
    await close();
    await launch();
    assert.equal((await second('/login', 'POST', { pin })).status, 429);
    assert.equal((await second('/ranking?period=all')).body[0].minutes, 75);
    assert.equal((await second('/settings')).headers.get('access-control-allow-origin'), site);
  } finally {
    if (server?.listening) await close();
    await rm(folder, { recursive: true, force: true });
  }
});
