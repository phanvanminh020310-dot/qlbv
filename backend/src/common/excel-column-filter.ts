import { sql, type SQL } from 'drizzle-orm';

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
      return Array.isArray(f.values) && f.values.length
        ? sql`(${text}) in (${sql.join(f.values.slice(0, 200).map((x) => sql`${String(x)}`), sql`, `)})`
        : undefined;
    case 'notIn':
      return Array.isArray(f.values) && f.values.length
        ? sql`(${text}) not in (${sql.join(f.values.slice(0, 200).map((x) => sql`${String(x)}`), sql`, `)})`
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

/** Áp colFilters với danh sách trắng key -> biểu thức. */
export function columnFilterConditions(raw: string | undefined, exprs: Record<string, unknown>): SQL[] {
  const parsed = parseColumnFilters(raw);
  const out: SQL[] = [];
  for (const [key, f] of Object.entries(parsed).slice(0, 40)) {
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
