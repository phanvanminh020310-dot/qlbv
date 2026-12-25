import { BadRequestException } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { normalizeSearchText, unaccentIlike } from './user-options';

/**
 * Chuẩn lọc cột kiểu Excel dùng chung mọi bảng (xem docs/table-filter-standard.md).
 * Frontend gửi query `colFilters` = JSON { [key]: { op, value, value2/min/max, values } }
 * và `sortBy`/`sortDir`. Key phải nằm trong danh sách trắng exprs của từng module.
 */
export interface ColumnFilter {
  op?: string;
  value?: unknown;
  value2?: unknown;
  min?: unknown;
  max?: unknown;
  values?: unknown[];
}

export function parseColumnFilters(raw?: string): Record<string, ColumnFilter> {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw);
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}

const esc = (v: string) => v.replace(/[%_\\]/g, '\\$&');

/** Điều kiện SQL cho một cột theo toán tử Excel. expr là cột/biểu thức drizzle. */
export function columnFilterCondition(expr: unknown, f: ColumnFilter): SQL | undefined {
  const op = String(f.op ?? 'contains');
  const text = sql`coalesce((${expr})::text,'')`;
  const v = f.value === undefined || f.value === null ? '' : String(f.value);
  switch (op) {
    case 'empty':
      return sql`(${expr}) is null or (${text}) = ''`;
    case 'notEmpty':
      return sql`(${expr}) is not null and (${text}) <> ''`;
    case 'color':
    case 'in':
      // Trần 2000 giá trị: đủ cho "Chọn tất cả kết quả tìm" của popup, vẫn chặn payload vô hạn.
      return Array.isArray(f.values) && f.values.length
        ? sql`(${text}) in (${sql.join(f.values.slice(0, 2000).map((x) => sql`${String(x)}`), sql`, `)})`
        : undefined;
    case 'notIn':
      return Array.isArray(f.values) && f.values.length
        ? sql`(${text}) not in (${sql.join(f.values.slice(0, 2000).map((x) => sql`${String(x)}`), sql`, `)})`
        : undefined;
    case 'range':
    case 'between': {
      const lo = f.min ?? f.value;
      const hi = f.max ?? f.value2;
      const parts: SQL[] = [];
      if (lo !== undefined && lo !== null && lo !== '') parts.push(sql`(${expr}) >= ${lo as never}`);
      if (hi !== undefined && hi !== null && hi !== '') parts.push(sql`(${expr}) <= ${hi as never}`);
      return parts.length ? sql`(${sql.join(parts, sql` and `)})` : undefined;
    }
    case 'eq':
      return v === '' ? undefined : sql`(${text}) = ${v}`;
    case 'neq':
      return v === '' ? undefined : sql`(${text}) <> ${v}`;
    case 'gt':
      return v === '' ? undefined : sql`(${expr}) > ${f.value as never}`;
    case 'gte':
      return v === '' ? undefined : sql`(${expr}) >= ${f.value as never}`;
    case 'lt':
      return v === '' ? undefined : sql`(${expr}) < ${f.value as never}`;
    case 'lte':
      return v === '' ? undefined : sql`(${expr}) <= ${f.value as never}`;
    case 'startsWith':
      return v === '' ? undefined : sql`(${text}) ilike ${`${esc(v)}%`}`;
    case 'endsWith':
      return v === '' ? undefined : sql`(${text}) ilike ${`%${esc(v)}`}`;
    case 'notContains':
      return v === '' ? undefined : sql`(${text}) not ilike ${`%${esc(v)}%`}`;
    case 'contains':
    default:
      return v === '' ? undefined : sql`(${text}) ilike ${`%${esc(v)}%`}`;
  }
}

/** Áp colFilters với danh sách trắng key -> biểu thức. `excludeKey`: bỏ lọc của chính cột đang lấy giá trị phân biệt (như Excel). */
export function columnFilterConditions(
  raw: string | undefined,
  exprs: Record<string, unknown>,
  excludeKey?: string,
): SQL[] {
  const parsed = parseColumnFilters(raw);
  const out: SQL[] = [];
  for (const [key, f] of Object.entries(parsed).slice(0, 40)) {
    if (key === excludeKey) continue;
    if (!f || typeof f !== 'object') continue;
    const expr = exprs[key];
    if (!expr) continue;
    const c = columnFilterCondition(expr, f);
    if (c) out.push(c);
  }
  return out;
}

/** Sắp xếp theo sortBy (danh sách trắng) + sortDir asc/desc; trả undefined nếu không hợp lệ. */
export function columnSortOrder(
  sortBy: string | undefined,
  sortDir: string | undefined,
  exprs: Record<string, unknown>,
): SQL | undefined {
  if (!sortBy || !exprs[sortBy]) return undefined;
  const expr = exprs[sortBy];
  return sortDir === 'desc' ? sql`(${expr}) desc nulls last` : sql`(${expr}) asc nulls last`;
}

/* ============================================================ Giá trị phân biệt (popup lọc Excel)
 * Hợp đồng thống nhất mọi bảng:
 *   GET <list-endpoint>/filter-values?column=<key>&valueQ=<tìm trong popup>&offset=0&limit=100
 *       &<toàn bộ query lọc danh sách hiện tại gồm colFilters và q của danh sách>
 * Trả { items: [{ value, label?, count }], total }.
 * - value luôn là chuỗi ('' = ô trống) để khớp toán tử `in` của colFilters; label là nhãn
 *   tiếng Việt của mã trạng thái/loại khi backend biết (ô trống label '(Trống)').
 * - Sắp xếp giá trị tăng dần theo kiểu gốc của cột (số/ngày đúng thứ tự), ô trống CUỐI.
 * - valueQ tìm không dấu trên value hiển thị VÀ label; q giữ nguyên nghĩa từ khoá tìm của
 *   danh sách (không bị ghi đè). limit kẹp 1..200 (mặc định 100), offset >= 0.
 * - Áp mọi bộ lọc danh sách khác, bỏ lọc của chính `column` (colFilters + filters + tham số
 *   tương đương do từng module khai báo) để người dùng đổi lựa chọn được.
 * - listQ là bí danh cũ của q danh sách (nếu gửi cả hai, listQ thắng).
 */
export interface FilterValuesQuery {
  column?: string;
  /** Từ khoá tìm kiếm của danh sách (giữ nguyên nghĩa như ở list). */
  q?: string;
  /** Tìm giá trị trong popup (không dấu) — tên riêng để không ghi đè q của danh sách. */
  valueQ?: string;
  /** Bí danh cũ của q danh sách. */
  listQ?: string;
  offset?: string | number;
  limit?: string | number;
  [key: string]: unknown;
}

export interface FilterValueItem {
  value: string;
  label?: string;
  count: number;
}

export interface FilterValuesResult {
  items: FilterValueItem[];
  total: number;
}

/** Nhãn theo cột: { [column]: { [value]: label } }. */
export type FilterValueLabels = Record<string, Record<string, string>>;

export const EMPTY_VALUE_LABEL = '(Trống)';

/** Tách q popup / q danh sách và bỏ các tham số điều khiển khỏi query danh sách. */
export function splitFilterValuesQuery(query: FilterValuesQuery): {
  column: string;
  valueQ: string;
  offset: number;
  limit: number;
  listQuery: Record<string, unknown>;
} {
  const { column, q, valueQ, listQ, offset, limit, page, pageSize, ...rest } = query ?? {};
  return {
    column: String(column ?? ''),
    valueQ: String(valueQ ?? '').trim(),
    offset: Math.max(0, Math.floor(Number(offset)) || 0),
    limit: Math.min(200, Math.max(1, Math.floor(Number(limit)) || 100)),
    // q giữ nguyên nghĩa từ khoá của danh sách; listQ (bí danh cũ) thắng nếu có.
    listQuery: { ...rest, q: listQ !== undefined && listQ !== null ? listQ : q },
  };
}

/** Kiểm tra column thuộc danh sách trắng; cột lạ/thiếu -> 400 rõ ràng. */
export function assertFilterColumn(column: string, exprs: Record<string, unknown>): unknown {
  const expr = column ? exprs[column] : undefined;
  if (!expr) {
    throw new BadRequestException(
      column ? `Cột lọc không hợp lệ: ${column}` : 'Thiếu tham số column (cột cần lấy giá trị lọc)',
    );
  }
  return expr;
}

/** Bỏ lọc của một cột khỏi chuỗi filters nâng cao `field:op:value,...`. */
export function stripAdvancedFilter(raw: string | undefined, column: string): string | undefined {
  if (!raw) return raw;
  const kept = raw.split(',').filter((chunk) => chunk.trim().split(':')[0]?.trim() !== column);
  return kept.length ? kept.join(',') : undefined;
}

/**
 * CrudTable gửi kèm bản chuyển đổi của colFilters sang `filters=` (mất độ chính xác:
 * startsWith thành like, giá trị chứa dấu phẩy bị thay khoảng trắng). Khi cả hai cùng có,
 * colFilters là nguồn đúng — bỏ các mục filters trùng cột với colFilters, giữ lọc sâu khác.
 */
export function stripConvertedFilters(
  filtersRaw: string | undefined,
  colFiltersRaw: string | undefined,
): string | undefined {
  if (!filtersRaw) return filtersRaw;
  const colKeys = new Set(Object.keys(parseColumnFilters(colFiltersRaw)));
  if (!colKeys.size) return filtersRaw;
  const kept = filtersRaw.split(',').filter((chunk) => !colKeys.has(chunk.trim().split(':')[0]?.trim() ?? ''));
  return kept.length ? kept.join(',') : undefined;
}

/**
 * Chuẩn bị query danh sách cho filter-values: bỏ colFilters/filters của chính cột và
 * các tham số cấp cao tương đương cột đó (module khai báo qua `dropParams`).
 */
export function prepareFilterValuesListQuery(
  query: FilterValuesQuery,
  dropParams: Record<string, string[]> = {},
): ReturnType<typeof splitFilterValuesQuery> {
  const split = splitFilterValuesQuery(query);
  const listQuery = { ...split.listQuery };
  const parsed = parseColumnFilters(listQuery.colFilters as string | undefined);
  if (split.column in parsed) {
    delete parsed[split.column];
    listQuery.colFilters = Object.keys(parsed).length ? JSON.stringify(parsed) : undefined;
  }
  listQuery.filters = stripAdvancedFilter(listQuery.filters as string | undefined, split.column);
  for (const key of dropParams[split.column] ?? []) delete listQuery[key];
  return { ...split, listQuery };
}

function withLabels(
  rows: { value: string; count: number }[],
  labels?: Record<string, string>,
): FilterValueItem[] {
  return rows.map((r) => {
    const label = r.value === '' ? EMPTY_VALUE_LABEL : labels?.[r.value];
    return label && label !== r.value ? { value: r.value, label, count: r.count } : { value: r.value, count: r.count };
  });
}

/** Các value mà nhãn của chúng khớp từ khoá không dấu (kể cả '(Trống)'). */
function labelMatchedValues(valueQ: string, labels?: Record<string, string>): string[] {
  if (!valueQ) return [];
  const needle = normalizeSearchText(valueQ);
  const out: string[] = [];
  if (normalizeSearchText(EMPTY_VALUE_LABEL).includes(needle)) out.push('');
  for (const [value, label] of Object.entries(labels ?? {})) {
    if (normalizeSearchText(label).includes(needle)) out.push(value);
  }
  return out;
}

/**
 * Distinct + count theo một biểu thức trên bảng gốc của danh sách.
 * `where` phải là điều kiện của chính danh sách (quyền/scope + lọc khác, đã bỏ lọc của cột)
 * do builder dùng chung của module sinh ra — không tự dựng lại ở đây.
 * Biểu thức cột nối bảng nên viết dạng truy vấn con để chỉ cần một bảng gốc.
 */
export async function distinctFilterValues(
  db: { execute: (query: SQL) => Promise<{ rows: Record<string, unknown>[] }> },
  table: unknown,
  expr: unknown,
  where: SQL[],
  opts: { valueQ: string; offset: number; limit: number; labels?: Record<string, string> },
): Promise<FilterValuesResult> {
  const conds = [...where];
  if (opts.valueQ) {
    const byLabel = labelMatchedValues(opts.valueQ, opts.labels);
    const search = unaccentIlike(expr, opts.valueQ);
    conds.push(
      byLabel.length
        ? sql`(${search} or coalesce((${expr})::text, '') in (${sql.join(byLabel.map((v) => sql`${v}`), sql`, `)}))`
        : search,
    );
  }
  const whereSql = conds.length ? sql`where ${sql.join(conds, sql` and `)}` : sql``;
  const valueExpr = sql`coalesce((${expr})::text, '')`;
  // Khoá sắp xếp số học cho cột số (min(boolean) không tồn tại nên không min trực tiếp
  // trên biểu thức gốc); cột chữ/ngày/boolean sắp theo value (ISO/false<true đúng thứ tự).
  const grouped = sql`
    select ${valueExpr} as value, count(*)::int as count,
      min(case when (${expr})::text ~ '^-?[0-9]+(\.[0-9]+)?$' then ((${expr})::text)::float8 end) as num_key
    from ${table as never} ${whereSql}
    group by 1`;
  const [pageRes, totalRes] = await Promise.all([
    db.execute(sql`
      select value, count from (${grouped}) g
      order by (value = ''), num_key asc nulls last, value asc
      limit ${opts.limit} offset ${opts.offset}`),
    db.execute(sql`select count(*)::int as total from (${grouped}) g`),
  ]);
  const rows = (pageRes.rows ?? []).map((r) => ({ value: String(r.value ?? ''), count: Number(r.count) || 0 }));
  return { items: withLabels(rows, opts.labels), total: Number(totalRes.rows?.[0]?.total) || 0 };
}

/** Bản trong bộ nhớ cho danh sách vốn đã lọc ở tầng ứng dụng (phiên BHYT). */
export function distinctFilterValuesFromRows(
  rows: Record<string, unknown>[],
  column: string,
  opts: { valueQ: string; offset: number; limit: number; labels?: Record<string, string> },
): FilterValuesResult {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = row[column];
    const value = raw === null || raw === undefined ? '' : String(raw);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const needle = normalizeSearchText(opts.valueQ);
  const all = [...counts.entries()]
    .map(([value, count]) => ({ value, count }))
    .filter((r) => {
      if (!needle) return true;
      const label = r.value === '' ? EMPTY_VALUE_LABEL : (opts.labels?.[r.value] ?? '');
      return normalizeSearchText(r.value).includes(needle) || normalizeSearchText(label).includes(needle);
    })
    .sort((a, b) => {
      if (a.value === '' || b.value === '') return a.value === b.value ? 0 : a.value === '' ? 1 : -1;
      return a.value.localeCompare(b.value, 'vi', { numeric: true });
    });
  return { items: withLabels(all.slice(opts.offset, opts.offset + opts.limit), opts.labels), total: all.length };
}
