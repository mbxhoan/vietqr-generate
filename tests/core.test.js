import test from 'node:test';
import assert from 'node:assert/strict';
import banks from '../js/data/banks.js';
import { parseAmount } from '../js/core/amount.js';
import { findBank } from '../js/core/banks.js';
import { parseTextToRows, rowFromObject } from '../js/core/parser.js';
import { parseCsv, toCsv } from '../js/core/csv.js';
import { buildPayload } from '../js/core/vietqr.js';
import { accountKey, getRowState, issueQr, nameAcceptKey } from '../js/core/validate.js';

const createRow = (x) => ({ ...x });
const parse = (text) => parseTextToRows(text, { banks, title: 'Lương T12', createRow });

test('số tiền', () => {
  const cases = {
    '5368k': 5368000, '5.368k': 5368000, '5,5k': 5500, '10tr': 10000000, '10tr5': 10500000, '10,5 triệu': 10500000,
    '1tr250': 1250000, '10000000': 10000000, '9.500.000đ': 9500000, '9,484,000 VND': 9484000, '2 000 000': 2000000,
    '': 0, abc: 0, '-500': 0, '12abc34': 0, '1.5.2': 0, '10tr5x': 0,
  };
  for (const [input, expected] of Object.entries(cases)) assert.equal(parseAmount(input), expected, input);
});

test('ngân hàng chỉ khớp chính xác', () => {
  for (const [input, code] of [['Sacombank', 'STB'], ['Mb bank', 'MB'], ['Ngân hàng Techcombank', 'TCB'], ['VCB', 'VCB'],
    ['970422', 'MB'], ['Ngân hàng TMCP Á Châu', 'ACB'], ['Vietinbank - CN Sài Gòn', 'ICB']]) {
    assert.equal(findBank(banks, input)?.code, code, input);
  }
  for (const input of ['', 'bank', 'Ngân hàng', 'Viet', 'abc bank', 'Nguyen Thi Mai']) assert.equal(findBank(banks, input), null, input);
});

test('parse mẫu có dòng trống trước "Nội dung" và ngăn cách ----', () => {
  const rows = parse(`Lương tháng 4.2026 \n\nNguyen Thanh Dien \n060274629617\nSacombank\n5368k\n \n\nNội dung:\nLương CTV Thang 4.2026 Nguyen Thanh Dien\n\n----\nLam Dinh An\n19038844801015\nTechcombank\n4370k\n\nNội dung:\nLương CTV Lam Dinh An\n\n-----\n\nPham Thi Linh Uyen\nMb bank\n92292113012013\n10tr`);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.name, r.accountNo, r.amount]), [
    ['Nguyen Thanh Dien', '060274629617', 5368000], ['Lam Dinh An', '19038844801015', 4370000], ['Pham Thi Linh Uyen', '92292113012013', 10000000]]);
  assert.equal(rows[0].addInfo, 'Lương CTV Thang 4.2026 Nguyen Thanh Dien');
  assert.equal(rows[2].addInfo, 'Lương T12 Pham Thi Linh Uyen');
  assert.ok(rows.every((r) => !r.parseIssue));
});

test('parse dòng có nhãn STK:', () => {
  const rows = parse('Tran Van A\nSTK: 2403029999\nNgân hàng Techcombank\n2.000.000\n\nSTK: 0123 456 789 - MB Bank\nTên: Le Thi B\nSố tiền: 1tr5');
  assert.deepEqual(rows.map((r) => [r.name, r.accountNo, r.bankBin, r.amount]), [
    ['Tran Van A', '2403029999', '970407', 2000000], ['Le Thi B', '0123456789', '970422', 1500000]]);
});

test('số tiền dài không bị nhận thành số tài khoản', () => {
  const [row] = parse('Tran Van A\n5000000\n0451000123456\nVCB');
  assert.equal(row.accountNo, '0451000123456');
  assert.equal(row.amount, 5000000);
});

test('đoạn thiếu số tài khoản không bị mất, hai STK trong một khối bị báo', () => {
  const rows = parse('A Nguyen\n0123456789\nACB\n100k\n\nB Tran\nACB\n200k');
  assert.equal(rows.length, 2);
  assert.equal(rows[1].accountNo, '');
  assert.match(parse('A Nguyen\n0123456789\n9876543210\nACB\n100k')[0].parseIssue, /2 số tài khoản/);
});

test('import Excel giữ số 0 đầu, cảnh báo khi lưu dạng số', () => {
  const zero = rowFromObject({ STK: 60274629617 }, { banks, createRow, formatted: { STK: '060274629617' } });
  assert.equal(zero.accountNo, '060274629617');
  const lost = rowFromObject({ STK: 60274629617 }, { banks, createRow, formatted: { STK: '6.0275E+10' } });
  assert.deepEqual([lost.accountNo, lost.accountNumeric], ['60274629617', true]);
});

test('CSV', () => {
  assert.deepEqual(parseCsv('\uFEFFName;Amount\n"A; ""x""\nB";5k\n'), [{ Name: 'A; "x"\nB', Amount: '5k' }]);
  assert.match(toCsv([['=1+1', -5]]), /"'=1\+1","-5"/);
});

const row = { name: 'Nguyễn Văn A', accountNo: '0123456789', bankBin: '970422', amount: 100000, addInfo: 'Lương' };
const check = (status, extra = {}) => ({ key: accountKey(row), status, at: Date.now(), ...extra });

test('chỉ tạo QR khi được phép', () => {
  const state = (r, c) => getRowState(r, banks, c);
  assert.equal(state(row, null).status, 'unchecked');
  assert.equal(issueQr(row, banks, null), null);
  assert.equal(issueQr(row, banks, check('checking')), null);
  assert.equal(issueQr(row, banks, check('unavailable')), null);
  assert.ok(issueQr(row, banks, check('found', { accountName: 'NGUYEN VAN A' })));

  const wrong = check('found', { accountName: 'TRAN THI B' });
  assert.equal(state(row, wrong).status, 'name_mismatch');
  assert.equal(issueQr(row, banks, wrong), null);
  assert.ok(issueQr({ ...row, nameAccepted: nameAcceptKey(row) }, banks, wrong));

  const accepted = { ...row, manualAccepted: accountKey(row) };
  assert.ok(issueQr(accepted, banks, check('unavailable')));
  assert.equal(issueQr(accepted, banks, check('not_found')), null, 'không tồn tại thì không mở thủ công được');
  assert.equal(issueQr({ ...accepted, accountNo: '0123456780' }, banks, null), null, 'sửa STK thì xác nhận cũ mất hiệu lực');
  assert.equal(issueQr({ ...row, accountNo: '0123456780' }, banks, check('found', { accountName: 'NGUYEN VAN A' })), null);
  assert.equal(issueQr(row, banks, check('found', { accountName: 'NGUYEN VAN A', at: 0 })), null, 'kết quả quá hạn');
  assert.equal(issueQr({ ...row, amount: 0 }, banks, check('found', { accountName: 'NGUYEN VAN A' })), null);
  assert.equal(issueQr({ ...row, bankBin: '' }, banks, null), null);
});

test('payload VietQR', () => {
  const p = buildPayload({ bin: '970422', accountNo: '0123456789', amount: 100000, addInfo: 'Luong' });
  assert.match(p, /^000201010212/);
  assert.ok(p.includes('0006970422'));
  assert.throws(() => buildPayload({ bin: '970422', accountNo: '12', amount: 1 }));
});
