/**
 * Đọc số tiền bằng chữ tiếng Việt theo cách ghi trên chứng từ kế toán:
 *   8.579.592.573 → "Tám tỷ năm trăm bảy mươi chín triệu năm trăm chín mươi hai nghìn năm trăm bảy mươi ba đồng"
 * Quy tắc: "linh" cho hàng chục 0 (một trăm linh năm), "mươi/mười", "mốt" (hai mươi mốt), "tư" (hai mươi tư),
 * "lăm" (mười lăm, hai mươi lăm); nhóm "không trăm" khi đứng sau nhóm lớn hơn (một nghìn không trăm năm mươi).
 */
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ'];

function readTriple(n: number, full: boolean): string {
  const h = Math.floor(n / 100);
  const t = Math.floor((n % 100) / 10);
  const u = n % 10;
  const out: string[] = [];
  if (h || full) out.push(DIGITS[h]!, 'trăm');
  if (t === 0) {
    if (u && (h || full)) out.push('linh');
  } else if (t === 1) out.push('mười');
  else out.push(DIGITS[t]!, 'mươi');
  if (u) {
    if (u === 1 && t > 1) out.push('mốt');
    else if (u === 4 && t > 1) out.push('tư');
    else if (u === 5 && t > 0) out.push('lăm');
    else out.push(DIGITS[u]!);
  }
  return out.join(' ');
}

function readBelowBillion(n: number, full: boolean): string {
  const groups = [Math.floor(n / 1_000_000), Math.floor((n % 1_000_000) / 1000), n % 1000];
  const unit = ['triệu', 'nghìn', ''];
  const parts: string[] = [];
  groups.forEach((g, i) => {
    if (!g) return;
    parts.push(`${readTriple(g, full || parts.length > 0)}${unit[i] ? ` ${unit[i]}` : ''}`);
  });
  return parts.join(' ');
}

function readAny(n: number, full: boolean): string {
  if (n < 1_000_000_000) return readBelowBillion(n, full);
  const hi = Math.floor(n / 1_000_000_000);
  const lo = n % 1_000_000_000;
  const head = `${readAny(hi, full)} tỷ`;
  return lo ? `${head} ${readBelowBillion(lo, true)}` : head;
}

/** Số nguyên không âm → chữ thường, không đơn vị (phần lẻ thập phân bị bỏ). */
export function vnNumberWords(value: number): string {
  const n = Math.floor(Math.abs(Number(value) || 0));
  return n === 0 ? 'không' : readAny(n, false);
}

/** Số tiền → "Tám tỷ … đồng" (viết hoa chữ cái đầu). */
export function vnMoneyWords(value: number): string {
  const text = `${vnNumberWords(Math.round(Number(value) || 0))} đồng`;
  const cap = text.charAt(0).toUpperCase() + text.slice(1);
  return Number(value) < 0 ? `Âm ${text}` : cap;
}
