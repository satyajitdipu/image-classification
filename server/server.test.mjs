import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { io as connect } from 'socket.io-client';
import { createServer } from './app.mjs';
import { sanitize } from './boards.mjs';

let base, ctx, dir;
const result = { labels: [{ label: 'cat', score: 0.9 }], nsfwScore: 0.01 };

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-'));
  ctx = createServer({ dataDir: dir, classify: async () => result });
  await new Promise((r) => ctx.server.listen(0, r));
  base = `http://localhost:${ctx.server.address().port}`;
});
after(() => {
  ctx.io.close();
  ctx.flush();
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (url, body, cookie = '') => fetch(base + url, {
  method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body),
});
const signup = async (username) => {
  const res = await post('/api/signup', { username, password: 'password123' });
  assert.equal(res.status, 201);
  return res.headers.get('set-cookie').split(';')[0];
};
const socketFor = (cookie) => new Promise((resolve, reject) => {
  const s = connect(base, { extraHeaders: { cookie }, forceNew: true, reconnection: false });
  s.on('connect', () => resolve(s));
  s.on('connect_error', reject);
});

test('signup, login, logout', async () => {
  const cookie = await signup('alice');
  assert.equal((await post('/api/signup', { username: 'ALICE', password: 'password123' })).status, 409);
  assert.equal((await post('/api/signup', { username: 'x', password: 'short' })).status, 400);
  assert.equal((await post('/api/login', { username: 'alice', password: 'wrong-pass' })).status, 401);
  assert.equal((await post('/api/login', { username: 'alice', password: 'password123' })).status, 200);
  const me = async () => (await (await fetch(`${base}/api/me`, { headers: { cookie } })).json()).user;
  assert.equal((await me()).username, 'alice');
  const socket = await socketFor(cookie);
  const closed = new Promise((r) => socket.once('disconnect', r));
  await post('/api/logout', {}, cookie);
  await closed;
  assert.equal(await me(), null);
});

test('passwords are not stored in plaintext', () => {
  ctx.flush();
  assert.ok(!fs.readFileSync(path.join(dir, 'users.json'), 'utf8').includes('password123'));
});

test('classify needs a login and an image, and records history', async () => {
  const send = (cookie, type) => fetch(`${base}/api/classify`, {
    method: 'POST', headers: { cookie, 'content-type': type, 'x-file-name': 'a%20b.png' }, body: 'data',
  });
  assert.equal((await send('', 'image/png')).status, 401);
  const cookie = await signup('bob');
  assert.equal((await send(cookie, 'text/plain')).status, 415);
  assert.equal((await send(cookie, 'image/png')).status, 200);
  const { history } = await (await fetch(`${base}/api/history`, { headers: { cookie } })).json();
  assert.equal(history[0].name, 'a b.png');
});

test('boards sync between users, stay separate and reload', async () => {
  await assert.rejects(socketFor(''), /unauthorized/);
  const a = await socketFor(await signup('carol'));
  const b = await socketFor(await signup('dave'));
  const other = await socketFor(await signup('erin'));
  try {
    await a.emitWithAck('join', 'team');
    await b.emitWithAck('join', 'team');
    await other.emitWithAck('join', 'private');
    let leaked = false;
    other.on('set', () => { leaked = true; });
    const got = new Promise((r) => b.once('set', (id, object) => r({ id, object })));
    assert.deepEqual(await a.emitWithAck('set', 'r1', { type: 'rect', left: 1, evil: 1 }), {});
    assert.deepEqual(await got, { id: 'r1', object: { type: 'rect', left: 1 } });
    assert.ok((await a.emitWithAck('set', 'r2', { type: 'image', src: 'http://x' })).error);
    assert.equal((await b.emitWithAck('join', 'team')).objects.length, 1);
    await a.emitWithAck('set', 'r1', null);
    assert.equal((await b.emitWithAck('join', 'team')).objects.length, 0);
    assert.equal(leaked, false);
  } finally {
    for (const s of [a, b, other]) s.disconnect();
  }
});

test('sanitize drops pattern fills and bad paths', () => {
  assert.equal(sanitize({ type: 'rect', fill: { type: 'pattern' } }).fill, undefined);
  assert.equal(sanitize({ type: 'path', path: [['A', 'x']] }), null);
});
