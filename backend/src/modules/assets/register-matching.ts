import { normalizeKey } from '../users/user-import.parser';
import { defaultDsKhoa, type KhoaLine } from './ds-may';

/**
 * Đối chiếu giá trị ghi trong sổ DSMay với danh mục ĐÃ khai báo (khoa, loại, nguồn kinh phí).
 * Không bao giờ tạo hoặc sửa khoa/phòng, người dùng. Trùng nghĩa giữa hai mục → để người dùng chọn.
 */
export type Match = { id: number; label: string; via: 'alias' | 'direct' | 'dskhoa' | 'synonym' };
// reportCode mặc định 'B4' cho mọi khoa nên không dùng để đối chiếu.
export type DeptLike = { id: number; code: string; name: string; shortName?: string | null };

const prefixes = new Set(['khoa', 'ban', 'phong', 'p', 'k', 'tt', 'trungtam']);
/** "Khoa Nội tổng hợp" → "noitonghop", "P. CNTT" → "cntt". */
export function stripKey(v: string) {
  const words = v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  while (words.length > 1 && prefixes.has(words[0])) words.shift();
  return words.join('');
}

class Index {
  private map = new Map<string, number | null>();
  add(value: string | null | undefined, id: number) {
    if (!value) return;
    for (const key of new Set([normalizeKey(value), stripKey(value)])) {
      if (!key) continue;
      const cur = this.map.get(key);
      this.map.set(key, cur === undefined || cur === id ? id : null);
    }
  }
  /** id khi khớp duy nhất, null khi trùng nghĩa, undefined khi không thấy. */
  get(value: string): number | null | undefined {
    const a = this.map.get(normalizeKey(value));
    if (a !== undefined) return a;
    return this.map.get(stripKey(value));
  }
}

export function deptMatcher(depts: DeptLike[], aliases: Map<string, number>, khoa: KhoaLine[] = []) {
  const index = new Index();
  const byId = new Map(depts.map((d) => [d.id, d]));
  for (const d of depts) for (const v of [d.code, d.name, d.shortName]) index.add(v, d.id);
  const synonyms = [...khoa, ...defaultDsKhoa];
  const label = (id: number) => {
    const d = byId.get(id)!;
    return d.name + (d.code ? ` (${d.code})` : '');
  };
  return (value: string): Match | null => {
    const v = value.replace(/\s+/g, ' ').trim();
    if (!v) return null;
    const alias = aliases.get(normalizeKey(v));
    if (alias && byId.has(alias)) return { id: alias, label: label(alias), via: 'alias' };
    const direct = index.get(v);
    if (direct) return { id: direct, label: label(direct), via: 'direct' };
    // dskhoa: "A1" ↔ "KHOA NỘI TỔNG HỢP" ↔ "Khoa A1"
    const key = normalizeKey(v);
    const ids = new Set<number>();
    for (const k of synonyms) {
      if (![k.code, k.fullName, k.shortName].some((x) => x && (normalizeKey(x) === key || stripKey(x) === stripKey(v)))) continue;
      for (const x of [k.code, k.fullName, k.shortName]) {
        const id = x ? index.get(x) : undefined;
        if (id) ids.add(id);
      }
    }
    if (ids.size === 1) {
      const [id] = ids;
      return { id, label: label(id), via: 'dskhoa' };
    }
    return null;
  };
}

/** Nhóm máy → mã loại tài sản mặc định (mục con seed trong 0006), chỉ dùng khi mục đó còn tồn tại. */
const categorySynonyms: Record<string, string> = {
  maytinh: 'CNTT-MT', maytinhban: 'CNTT-MT', pc: 'CNTT-MT', laptop: 'CNTT-MT', maytinhxachtay: 'CNTT-MT',
  maytinhbang: 'CNTT-MT', tablet: 'CNTT-MT', maytinhdeban: 'CNTT-MT',
  thietbimang: 'CNTT-MANG', network: 'CNTT-MANG', thietbinetwork: 'CNTT-MANG', modem: 'CNTT-MANG',
  thietbimodem: 'CNTT-MANG', switch: 'CNTT-MANG', firewall: 'CNTT-MANG', server: 'CNTT-MANG', maychu: 'CNTT-MANG',
  wifi: 'CNTT-MANG', thietbiwifi: 'CNTT-MANG', thietbiap: 'CNTT-MANG', ap: 'CNTT-MANG', tuketnoi: 'CNTT-MANG',
  capketnoi: 'CNTT-MANG', hethongserver: 'CNTT-MANG',
  mayin: 'VP-IN', thietbimayin: 'VP-IN', mayscan: 'VP-IN', mayphotocopy: 'VP-IN', photocopy: 'VP-IN',
};

export type CatalogLike = { id: number; code: string; name: string };
export function catalogMatcher(rows: CatalogLike[], aliases: Map<string, number>, synonyms: Record<string, string> = {}) {
  const index = new Index();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byCode = new Map(rows.map((r) => [r.code.toLowerCase(), r.id]));
  for (const r of rows) for (const v of [r.code, r.name]) index.add(v, r.id);
  return (value: string): Match | null => {
    const v = value.replace(/\s+/g, ' ').trim();
    if (!v) return null;
    const alias = aliases.get(normalizeKey(v));
    const label = (id: number) => byId.get(id)!.name;
    if (alias && byId.has(alias)) return { id: alias, label: label(alias), via: 'alias' };
    const direct = index.get(v);
    if (direct) return { id: direct, label: label(direct), via: 'direct' };
    const code = synonyms[normalizeKey(v)] ?? synonyms[stripKey(v)];
    const id = code ? byCode.get(code.toLowerCase()) : undefined;
    return id ? { id, label: label(id), via: 'synonym' } : null;
  };
}
export const categoryMatcher = (rows: CatalogLike[], aliases: Map<string, number>) =>
  catalogMatcher(rows, aliases, categorySynonyms);

/** Nguồn kinh phí trong sổ → nguồn seed trong 0006. */
export const fundingMatcher = (rows: CatalogLike[], aliases: Map<string, number>) =>
  catalogMatcher(rows, aliases, {
    trencap: 'NSNN', capphat: 'NSNN', ngansach: 'NSNN', nsnn: 'NSNN',
    bvtucandoi: 'QPTSN', tucandoi: 'QPTSN', quyphattrien: 'QPTSN',
    taitro: 'VIEN_TRO', vientro: 'VIEN_TRO', chotang: 'VIEN_TRO',
    xahoihoa: 'XHH', xhh: 'XHH',
  });

/** "Camera giám sát" → "CAMERAGIAMSAT" (dùng cho mã loại/vị trí tự tạo). */
export function slug(v: string, max = 24) {
  return normalizeKey(v).toUpperCase().slice(0, max) || 'KHAC';
}
