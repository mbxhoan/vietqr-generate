import bundledBanks from './data/banks.js';
import { getRowState } from './core/validate.js';
import { getCheck, reloadChecks } from './verify.js';
import { KEYS, read, write } from './store.js';

export const UNGROUPED = 'Chưa phân nhóm';

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);
const isBankList = (v) => Array.isArray(v) && v.length > 20 && v.every((b) => /^\d{6}$/.test(b.bin) && b.code);

export const state = { title: '', groupName: UNGROUPED, rows: [], orders: [], groups: [UNGROUPED], banks: bundledBanks };

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
export const emit = () => listeners.forEach((fn) => fn());

export function defaultTitle(now = new Date()) {
  return `Lương tháng ${now.getMonth() + 1}.${now.getFullYear()}`;
}

export function createRow(data = {}) {
  return {
    id: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    name: '', accountNo: '', bankInput: '', bankBin: '', amount: 0, addInfo: '', note: '',
    paymentStatus: 'new',
    groupName: state.groupName,
    createdAt: new Date().toISOString(),
    ...data,
  };
}

export function load() {
  const groups = read(KEYS.groups, [], Array.isArray).filter((g) => typeof g === 'string' && g);
  const orders = read(KEYS.orders, [], Array.isArray).filter(isObject);
  const ws = read(KEYS.workspace, {}, isObject);

  state.title = ws.title || defaultTitle();
  state.groupName = ws.groupName || UNGROUPED;
  state.rows = (Array.isArray(ws.rows) ? ws.rows : []).filter(isObject).map((r) => createRow({ ...r, groupName: r.groupName || state.groupName }));
  state.orders = orders.map((o) => createRow({ ...o, groupName: o.groupName || UNGROUPED }));
  state.groups = [...new Set([UNGROUPED, ...groups, state.groupName, ...state.orders.map((o) => o.groupName), ...state.rows.map((r) => r.groupName)])];
  state.banks = read(KEYS.banks, bundledBanks, isBankList);
  reloadChecks();
}

export function save() {
  write(KEYS.workspace, { title: state.title, groupName: state.groupName, rows: state.rows });
  write(KEYS.orders, state.orders);
  write(KEYS.groups, state.groups);
}

/** Đồng bộ các dòng đã có trong lịch sử, lưu và vẽ lại. */
export function changed() {
  const byId = new Map(state.rows.map((r) => [r.id, r]));
  state.orders = state.orders.map((o) => (byId.has(o.id) ? { ...o, ...byId.get(o.id) } : o));
  save();
  emit();
}

export const stateOf = (row) => getRowState(row, state.banks, getCheck(row));

export function commitToHistory() {
  const known = new Set(state.orders.map((o) => o.id));
  const fresh = state.rows.filter((r) => !known.has(r.id) && stateOf(r).canIssue);
  state.orders = [...fresh.map((r) => ({ ...r })), ...state.orders];
  if (fresh.length) changed();
  return fresh.length;
}

/** Sửa một đơn theo id, ở cả bàn làm việc lẫn lịch sử. */
export function patch(id, data) {
  for (const list of [state.rows, state.orders]) {
    const item = list.find((x) => x.id === id);
    if (item) Object.assign(item, data);
  }
  changed();
}

/** Chụp lại dữ liệu; trả về hàm hoàn tác. */
export function snapshot() {
  const copy = structuredClone({ title: state.title, groupName: state.groupName, rows: state.rows, orders: state.orders, groups: state.groups });
  return () => {
    Object.assign(state, copy);
    save();
    emit();
  };
}

export async function refreshBanks() {
  try {
    const res = await fetch('https://api.vietqr.io/v2/banks', { signal: AbortSignal.timeout(8000) });
    const json = await res.json();
    const list = (json.data || [])
      .filter((b) => String(b.transferSupported ?? b.isTransfer ?? 1) !== '0')
      .map((b) => ({ bin: String(b.bin), code: b.code, shortName: b.shortName || b.short_name || b.code, name: b.name }))
      // Một BIN có thể xuất hiện hai lần (ví dụ 971022): giữ mục đầu.
      .filter((b, i, all) => all.findIndex((x) => x.bin === b.bin) === i);
    if (json.code !== '00' || !isBankList(list)) return false;
    state.banks = list;
    write(KEYS.banks, list);
    emit();
    return true;
  } catch {
    return false;
  }
}
