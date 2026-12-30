import test from 'node:test';
import assert from 'node:assert/strict';
import handler, { lookup } from '../api/lookup.js';

const env = { CASSO_APP_ID: 'a', CASSO_APP_SECRET: 'b' };
const body = { bin: '970422', accountNumber: '0123456789' };
const reply = (status, json) => ({ ok: status < 300, status, json: async () => json });
const casso = (status, json) => async (url) => (url.endsWith('/oauth/token') ? reply(200, { access_token: 't' }) : reply(status, json));

test('phân loại kết quả Casso', async () => {
  const run = (status, json) => lookup(body, env, casso(status, json));
  assert.deepEqual(await run(200, { code: '00', data: { accountName: 'NGUYEN VAN A' } }), { status: 'found', accountName: 'NGUYEN VAN A' });
  assert.deepEqual(await run(200, { code: '42' }), { status: 'not_found' });
  for (const [status, json] of [[200, { code: '45' }], [200, { code: '00', data: {} }], [500, {}], [429, {}], [400, {}]]) {
    assert.equal((await run(status, json)).status, 'unavailable');
  }
  assert.equal((await run(403, { error: 'insufficient_scope' })).reason, 'forbidden');
  assert.match((await run(403, { error: 'plan_required' })).message, /chưa có gói/);
  for (const code of ['00', '42']) {
    assert.equal((await run(200, { code, isSample: true, data: { accountName: 'TEN GIA' } })).reason, 'sample');
  }
  assert.equal((await lookup(body, env, async () => { throw new Error('offline'); })).status, 'unavailable');
  assert.equal((await lookup(body, {}, casso(200, {}))).reason, 'not_configured');
});

test('handler đòi mã truy cập', async () => {
  const call = async (headers, payload = body) => {
    const res = { setHeader() {}, status(c) { this.code = c; return this; }, json(j) { this.body = j; return this; } };
    await handler({ method: 'POST', headers, body: payload }, res);
    return res;
  };
  delete process.env.APP_ACCESS_CODE;
  assert.equal((await call({})).body.reason, 'not_configured');
  process.env.APP_ACCESS_CODE = 'mã bí mật';
  delete process.env.CASSO_APP_ID;
  assert.equal((await call({ 'x-access-code': 'sai' })).code, 401);
  assert.equal((await call({ 'x-access-code': encodeURIComponent('mã bí mật') }, { bin: '1' })).code, 400);
});
