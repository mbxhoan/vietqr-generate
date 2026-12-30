import { parseAmount } from './amount.js';
import { findBank } from './banks.js';
import { cleanAccount, normalizeKey, stripDiacritics } from './text.js';

const CONTENT_LABEL = /^(?:n[oộ]i\s*dung(?:\s*(?:ck|chuy[eể]n\s*kho[aả]n))?|nd(?:ck)?)\s*(?::|$)/i;
const ACCOUNT_LABEL = /^(?:stk|s[oố]\s*(?:tk|t[aà]i\s*kho[aả]n)|t[aà]i\s*kho[aả]n|tk|account(?:\s*(?:no|number))?)(?![\p{L}])\s*[:.\-]?\s*/iu;
const NAME_LABEL = /^(?:h[oọ]\s*(?:v[aà]\s*)?t[eê]n|t[eê]n(?:\s*ng[uư][oờ]i\s*nh[aậ]n)?|ng[uư][oờ]i\s*nh[aậ]n|ch[uủ]\s*(?:tk|t[aà]i\s*kho[aả]n)|name)\s*:\s*/iu;
const BANK_LABEL = /^(?:ng[aâ]n\s*h[aà]ng|nh|bank)\s*:\s*/iu;
const AMOUNT_LABEL = /^(?:s[oố]\s*ti[eề]n|ti[eề]n|l[uư][oơ]ng|amount)\s*:\s*/iu;
const HEADER_LINE = /^(?:l[uư][oơ]ng|th[uư][oở]ng|danh\s*s[aá]ch|thanh\s*to[aá]n)\b.*(?:th[aá]ng|k[yỳ]|\d{4})/iu;

const hasMoneyMark = (s) => /(?:\d\s*(?:k|nghìn|nghin|ngàn|tr|triệu|trieu|m|vnd|vnđ|đ)\d{0,3}|\d[.,]\d{3})$/iu.test(s);
const isDigitsLine = (s) => /^\d{6,19}$/.test(s.replace(/[\s-]+/g, ''));
const looksLikeMoneyNumber = (s) => /^\d{4,9}$/.test(s) && s.endsWith('000') && !s.startsWith('0');

/** Tách một dòng thành các phần đã gắn nhãn (STK:, Ngân hàng:, ...) hoặc dòng tự do. */
function classify(line) {
  if (ACCOUNT_LABEL.test(line)) {
    const rest = line.replace(ACCOUNT_LABEL, '').trim();
    const m = rest.match(/^([0-9][0-9 .\-]*[0-9]|[0-9A-Za-z]{6,19})(.*)$/);
    if (!m) return [{ type: 'account', value: rest }];
    const tail = m[2].replace(/^[\s\-–|,;:()]+|[\s\-–|,;()]+$/g, '');
    return [{ type: 'account', value: cleanAccount(m[1]) }, ...(tail ? classify(tail) : [])];
  }
  if (NAME_LABEL.test(line)) return [{ type: 'name', value: line.replace(NAME_LABEL, '').trim() }];
  if (BANK_LABEL.test(line)) return [{ type: 'bank', value: line.replace(BANK_LABEL, '').trim() }];
  if (AMOUNT_LABEL.test(line)) return [{ type: 'amount', value: line.replace(AMOUNT_LABEL, '').trim() }];
  return [{ type: 'free', value: line }];
}

function kinds(lines) {
  const items = lines.flatMap(classify);
  return {
    account: items.some((i) => i.type === 'account' || (i.type === 'free' && isDigitsLine(i.value) && !looksLikeMoneyNumber(i.value))),
    amount: items.some((i) => i.type === 'amount' || (i.type === 'free' && (hasMoneyMark(i.value) ? parseAmount(i.value) > 0 : looksLikeMoneyNumber(i.value)))),
  };
}

/** Gộp các đoạn cách nhau bằng dòng trống thành từng người nhận. */
export function splitBlocks(text) {
  const sections = String(text || '').replace(/\r/g, '').split(/^\s*[-=_*]{3,}\s*$/m);
  const blocks = [];
  for (const section of sections) {
    let current = null;
    for (const paragraph of section.split(/\n\s*\n/)) {
      const lines = paragraph.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      const contentAt = lines.findIndex((l) => CONTENT_LABEL.test(l));
      const head = contentAt >= 0 ? lines.slice(0, contentAt) : lines;
      const next = kinds(head);
      if (current) {
        const have = kinds(current.head);
        const startsNew = head.length
          && ((have.account && next.account) || (have.amount && next.amount) || (have.account && have.amount));
        if (!startsNew) {
          current.lines.push(...lines);
          current.head.push(...head);
          continue;
        }
        blocks.push(current);
      }
      current = { lines, head: [...head] };
    }
    if (current) blocks.push(current);
  }
  return blocks.map((b) => b.lines);
}

function parseBlock(lines, banks) {
  let content = '';
  const contentAt = lines.findIndex((l) => CONTENT_LABEL.test(l));
  let body = lines;
  if (contentAt >= 0) {
    const same = lines[contentAt].replace(CONTENT_LABEL, '').trim();
    content = same || lines.slice(contentAt + 1).join(' ').trim();
    body = lines.slice(0, contentAt);
  }
  if (body.length > 1 && HEADER_LINE.test(body[0]) && !isDigitsLine(body[0])) body = body.slice(1);

  const items = body.flatMap((l) => l.split(/\s*[|;\t]\s*/)).filter(Boolean).flatMap(classify);
  const found = { name: '', account: '', bank: '', amount: '' };
  const accounts = new Set();
  const amounts = new Set();
  const used = new Set();
  const take = (item, field) => {
    if (!found[field]) found[field] = item.value;
    used.add(item);
  };

  for (const item of items) {
    if (item.type === 'free') continue;
    take(item, item.type);
    if (item.type === 'account') accounts.add(item.value);
    if (item.type === 'amount') amounts.add(parseAmount(item.value));
  }
  const free = () => items.filter((i) => i.type === 'free' && !used.has(i));

  for (const item of free()) {
    if (hasMoneyMark(item.value) && parseAmount(item.value)) {
      amounts.add(parseAmount(item.value));
      take(item, 'amount');
    }
  }
  let digits = free().filter((i) => isDigitsLine(i.value));
  if (!found.amount && (found.account || digits.length > 1)) {
    const money = free().find((i) => looksLikeMoneyNumber(i.value) || /^\d{4,5}$/.test(i.value));
    if (money) {
      amounts.add(parseAmount(money.value));
      take(money, 'amount');
    }
  }
  digits = free().filter((i) => isDigitsLine(i.value));
  for (const item of digits) {
    const value = cleanAccount(item.value);
    if (found.amount === '' && found.account && looksLikeMoneyNumber(value)) take(item, 'amount');
    else {
      accounts.add(value);
      take({ ...item, value }, 'account');
      used.add(item);
    }
  }
  if (!found.amount) {
    const rest = free().find((i) => /^\d+$/.test(i.value) && i.value.length >= 4);
    if (rest) take(rest, 'amount');
  }
  for (const item of free()) {
    if (!found.bank && (findBank(banks, item.value) || /\bbank\b|bank$|ngan hang/i.test(stripDiacritics(item.value)))) take(item, 'bank');
  }
  const nameItem = free().find((i) => /\p{L}/u.test(i.value) && !findBank(banks, i.value) && !HEADER_LINE.test(i.value));
  if (!found.name && nameItem) take(nameItem, 'name');

  const issues = [];
  if (accounts.size > 1) issues.push(`Khối này có ${accounts.size} số tài khoản (${[...accounts].join(', ')}), hãy kiểm tra lại`);
  if (amounts.size > 1) issues.push('Khối này có nhiều số tiền, hãy kiểm tra lại');
  return { ...found, content, parseIssue: issues.join('. ') };
}

export function parseTextToRows(text, { banks, title = 'Lương', createRow }) {
  return splitBlocks(text)
    .map((lines) => ({ lines, parsed: parseBlock(lines, banks) }))
    // Bỏ đoạn chỉ là tiêu đề, không chứa thông tin chuyển khoản nào.
    .filter(({ lines, parsed: p }) => p.account || p.amount || p.bank || p.content || !lines.every((l) => HEADER_LINE.test(l)))
    .map(({ parsed: p }) => createRow({
      name: p.name,
      accountNo: p.account,
      bankInput: p.bank,
      bankBin: findBank(banks, p.bank)?.bin || '',
      amount: parseAmount(p.amount),
      addInfo: p.content || (p.name ? `${title} ${p.name}` : ''),
      parseIssue: p.parseIssue,
    }));
}

/** Một dòng từ file Excel/CSV. `formatted` là cùng dòng đó dưới dạng chữ hiển thị trong Excel. */
export function rowFromObject(obj, { banks, createRow, formatted = obj }) {
  const keys = Object.keys(obj || {});
  const findKey = (names) => {
    const wanted = names.map(normalizeKey);
    return keys.find((k) => wanted.includes(normalizeKey(k)))
      ?? keys.find((k) => wanted.some((w) => normalizeKey(k).startsWith(w)));
  };
  const get = (source, ...names) => {
    const key = findKey(names);
    return key === undefined ? '' : source[key] ?? '';
  };

  const bankInput = String(get(obj, 'Bank', 'Ngân hàng', 'Bank Name', 'Bank Code', 'Bank BIN')).trim();
  const accountNames = ['Account No', 'Số tài khoản', 'Account Number', 'AccountNo', 'STK'];
  const rawAccount = get(obj, ...accountNames);
  let accountNo = cleanAccount(rawAccount);
  let accountNumeric = false;
  if (typeof rawAccount === 'number') {
    const shown = cleanAccount(get(formatted, ...accountNames));
    const hasZeroFormat = /^0\d+$/.test(shown);
    accountNo = hasZeroFormat ? shown : Number.isSafeInteger(rawAccount) ? String(rawAccount) : '';
    accountNumeric = !hasZeroFormat;
  }

  return createRow({
    name: String(get(obj, 'Name', 'Tên người nhận', 'Account Name', 'Beneficiary Name')).trim(),
    accountNo,
    accountNumeric,
    bankInput,
    bankBin: findBank(banks, bankInput)?.bin || '',
    amount: parseAmount(get(obj, 'Amount', 'Số tiền', 'Amount VND', 'Số tiền VND')),
    addInfo: String(get(obj, 'Transfer Content', 'Nội dung', 'Add Info', 'Description')).trim(),
    note: String(get(obj, 'Note', 'Ghi chú')).trim(),
  });
}
