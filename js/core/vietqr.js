// Payload EMVCo / NAPAS 247 (chuyển khoản tới số tài khoản).
const field = (id, value) => {
  const content = String(value);
  if (content.length > 99) throw new Error(`Trường ${id} quá dài`);
  return id + String(content.length).padStart(2, '0') + content;
};

export function crc16(text) {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) crc = ((crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function buildPayload({ bin, accountNo, amount, addInfo }) {
  if (!/^\d{6}$/.test(bin)) throw new Error('BIN ngân hàng không hợp lệ');
  if (!/^[0-9A-Za-z]{6,19}$/.test(accountNo)) throw new Error('Số tài khoản không hợp lệ');
  if (!Number.isSafeInteger(amount) || amount <= 0 || String(amount).length > 13) throw new Error('Số tiền không hợp lệ');
  let out = field('00', '01')
    + field('01', '12')
    + field('38', field('00', 'A000000727') + field('01', field('00', bin) + field('01', accountNo)) + field('02', 'QRIBFTTA'))
    + field('53', '704')
    + field('54', amount)
    + field('58', 'VN');
  if (addInfo) out += field('62', field('08', addInfo));
  out += '6304';
  return out + crc16(out);
}
