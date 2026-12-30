import { normalizeKey } from './text.js';

const ALIASES = {
  mb: 'MB', mbbank: 'MB', quandoi: 'MB',
  tech: 'TCB', tcb: 'TCB', techcombank: 'TCB',
  sacom: 'STB', stb: 'STB', sacombank: 'STB',
  vcb: 'VCB', vietcombank: 'VCB', ngoaithuong: 'VCB',
  bidv: 'BIDV', dautuphattrien: 'BIDV',
  vietin: 'ICB', icb: 'ICB', vietinbank: 'ICB', congthuong: 'ICB',
  agribank: 'VBA', agri: 'VBA', vba: 'VBA', nongnghiep: 'VBA',
  vpb: 'VPB', tpb: 'TPB', hdb: 'HDB', eib: 'EIB', lpb: 'LPB',
  lienvietpostbank: 'LPB', pvcombank: 'PVCB', vietcapitalbank: 'VCCB', banviet: 'VCCB',
};

const compact = (s) => normalizeKey(s).replace(/ /g, '');

/**
 * Chỉ khớp CHÍNH XÁC (BIN, mã, tên ngắn, tên đầy đủ, bí danh). Không so chuỗi con:
 * chọn nhầm ngân hàng là chuyển nhầm tiền.
 */
export function findBank(banks, input) {
  const key = normalizeKey(input);
  if (!key) return null;
  const stripped = key
    .replace(/\b(chi nhanh|cn|pgd)\b.*$/, '')
    .replace(/^(ngan hang|nh|bank)\b/, '')
    .replace(/^ *(tmcp|thuong mai co phan)\b/, '')
    .trim();

  for (const candidate of [compact(key), compact(stripped)]) {
    if (!candidate) continue;
    const found = banks.find((b) => [b.bin, b.code, b.shortName, b.name].some((v) => v && compact(v) === candidate))
      || banks.find((b) => b.code === ALIASES[candidate]);
    if (found) return found;
  }
  return null;
}

export function getBankByBin(banks, bin) {
  return banks.find((b) => b.bin === String(bin)) || null;
}

export function bankName(bank) {
  return bank ? bank.shortName || bank.code : '';
}
