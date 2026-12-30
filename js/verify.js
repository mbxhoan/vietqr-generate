import { accountKey, TTL } from './core/validate.js';
import { cleanAccount } from './core/text.js';
import { KEYS, read, write } from './store.js';

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
let saved = read(KEYS.checks, {}, isObject);
const transient = new Map(); // checking / unavailable: không lưu lại

export function reloadChecks() {
  saved = read(KEYS.checks, {}, isObject);
}

export function getCheck(row) {
  const key = accountKey(row);
  const check = transient.get(key) || saved[key];
  return check ? { ...check, key } : null;
}

export function getAccessCode() {
  return read(KEYS.accessCode, '') || '';
}

export function setAccessCode(code) {
  write(KEYS.accessCode, code);
}

export function forgetCheck(row) {
  const key = accountKey(row);
  transient.delete(key);
  delete saved[key];
  write(KEYS.checks, saved);
}

function remember(key, result) {
  if (result.status === 'found' || result.status === 'not_found') {
    transient.delete(key);
    const now = Date.now();
    saved = Object.fromEntries(Object.entries(saved).filter(([, c]) => now - c.at < (TTL[c.status] || 0)));
    saved[key] = { status: result.status, accountName: result.accountName || '', at: now };
    write(KEYS.checks, saved);
  } else {
    delete saved[key];
    transient.set(key, { status: 'unavailable', reason: result.reason, message: result.message, at: Date.now() });
  }
}

async function request(row) {
  if (!navigator.onLine) return { status: 'unavailable', reason: 'offline', message: 'Đang offline, không tra cứu được' };
  try {
    const res = await fetch('./api/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-access-code': encodeURIComponent(getAccessCode()) },
      body: JSON.stringify({ bin: row.bankBin, accountNumber: cleanAccount(row.accountNo) }),
      signal: AbortSignal.timeout(20000),
    });
    const json = await res.json();
    if (['found', 'not_found', 'unavailable'].includes(json.status)) return json;
    throw new Error('bad response');
  } catch {
    return { status: 'unavailable', reason: 'network', message: 'Không gọi được máy chủ xác minh' };
  }
}

// Lỗi ảnh hưởng mọi dòng: dừng cả loạt để khỏi tốn lượt và thời gian.
const STOP = new Set(['access_code', 'quota', 'not_configured', 'auth', 'forbidden', 'sample', 'offline', 'network']);

/** Tra cứu lần lượt các tài khoản (mỗi cặp ngân hàng + STK một lần). */
export async function verifyRows(rows, onUpdate) {
  const unique = [...new Map(rows.map((r) => [accountKey(r), { ...r }])).values()];
  const keys = unique.map(accountKey);
  keys.forEach((key) => transient.set(key, { status: 'checking', at: Date.now() }));
  onUpdate();
  let stopped = null;
  for (const [i, row] of unique.entries()) {
    const result = stopped || await request(row);
    remember(keys[i], result);
    if (STOP.has(result.reason)) stopped = result;
    onUpdate();
  }
  return stopped;
}
