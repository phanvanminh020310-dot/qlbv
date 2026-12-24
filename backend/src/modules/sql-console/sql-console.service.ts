import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import type { PoolClient } from 'pg';
import { DbService } from '../../db/db.service';
import { COLUMN_COMMENTS, COLUMN_COMMENTS_COMMON, TABLE_COMMENTS } from '../../db/schema-comments';
import type { AccessContext, ClientMeta } from '../../common/types/access-context';
import { AuditService } from '../audit/audit.service';
import { limitReadQuery, validateSql, type SqlOperation } from './sql-console.policy';

const PREVIEW_ROWS = 1_000;
const EXPORT_ROWS = 10_000;
const STATEMENT_TIMEOUT_MS = 15_000;
const LOCK_TIMEOUT_MS = 3_000;
export const WRITE_CONFIRM_TEXT = 'THUC THI';

export type ExportFormat = 'xlsx' | 'csv' | 'json';
export interface SqlConsoleRow { [key: string]: unknown }

export interface SqlQueryResult {
  operation: SqlOperation;
  columns: string[];
  rows: SqlConsoleRow[];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

interface PgResult {
  rows?: Record<string, unknown>[];
  rowCount?: number | null;
  fields?: Array<{ name: string }>;
}

function displayValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[binary ${value.length} bytes]`;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return '[object]';
    }
  }
  return value;
}

function displayRows(rows: Record<string, unknown>[]): SqlConsoleRow[] {
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, displayValue(value)])));
}

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  // Chặn công thức khi người dùng mở CSV bằng Excel/LibreOffice.
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function excelCell(value: unknown): unknown {
  if (typeof value === 'string' && /^[=+\-@]/.test(value)) return `'${value}`;
  return value;
}

/** Console SQL nội bộ: chỉ tài khoản có quyền data-tools.view (SUPER_ADMIN toàn quyền ngầm), có rào chắn cú pháp và audit riêng. */
@Injectable()
export class SqlConsoleService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  private assertAdmin(user: AccessContext): void {
    if (user.isSuperAdmin || user.permissions.includes('data-tools.view')) return;
    throw new ForbiddenException('Tài khoản chưa được cấp quyền Xem công cụ dữ liệu (data-tools.view)');
  }

  private auditSql(user: AccessContext, meta: ClientMeta, action: string, statement: string, detail: Record<string, unknown>): void {
    // AuditService tự nuốt lỗi ghi audit, nên console không bao giờ trả thành công
    // khi câu lệnh chưa được thực thi; nội dung SQL giữ lại để truy vết quản trị.
    void this.audit.log({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      action,
      module: 'SQL_CONSOLE',
      entity: 'sql_statement',
      entityId: '',
      description: `${action} SQL Console`,
      afterData: { statement: statement.slice(0, 100_000), ...detail },
      departmentId: user.departmentId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  private async readRows(statement: string, limit: number): Promise<{ result: PgResult; rows: Record<string, unknown>[]; truncated: boolean }> {
    const limited = limitReadQuery(statement, limit + 1);
    return this.db.withClient(async (client) => {
      await client.query('begin read only');
      try {
        await client.query(`set local statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
        await client.query(`set local lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
        const result = (await client.query(limited)) as PgResult;
        await client.query('commit');
        const raw = result.rows ?? [];
        return { result, rows: raw.slice(0, limit), truncated: raw.length > limit };
      } catch (error) {
        await client.query('rollback').catch(() => undefined);
        throw error;
      }
    });
  }

  /** Danh mục bảng/cột cùng khóa PK/FK cho trợ giúp SQL và sơ đồ quan hệ. */
  async schema(user: AccessContext) {
    this.assertAdmin(user);
    const data = await this.db.withClient(async (client) => {
      const [tables, columns, constraints] = await Promise.all([
        client.query(
          `select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`,
        ),
        client.query(
          `select table_name, column_name, data_type, is_nullable, column_default
             from information_schema.columns
            where table_schema = 'public'
            order by table_name, ordinal_position`,
        ),
        // pg_constraint pairs each local FK column with the corresponding target
        // column, including composite keys. information_schema alone loses that pairing.
        client.query(
          `select source_table.relname as table_name,
                  con.conname as constraint_name,
                  con.contype as constraint_type,
                  source_column.attname as column_name,
                  source_keys.ordinality as ordinal_position,
                  target_table.relname as foreign_table_name,
                  target_column.attname as foreign_column_name,
                  case con.confupdtype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' end as update_rule,
                  case con.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'd' then 'SET DEFAULT' end as delete_rule
             from pg_constraint con
             inner join pg_class source_table on source_table.oid = con.conrelid
             inner join pg_namespace source_schema on source_schema.oid = source_table.relnamespace
             inner join lateral unnest(con.conkey) with ordinality as source_keys(attnum, ordinality) on true
             inner join pg_attribute source_column on source_column.attrelid = con.conrelid and source_column.attnum = source_keys.attnum
             left join pg_class target_table on target_table.oid = con.confrelid
             left join lateral unnest(con.confkey) with ordinality as target_keys(attnum, ordinality) on target_keys.ordinality = source_keys.ordinality
             left join pg_attribute target_column on target_column.attrelid = con.confrelid and target_column.attnum = target_keys.attnum
            where source_schema.nspname = 'public' and con.contype in ('p', 'f')
            order by source_table.relname, con.conname, source_keys.ordinality`,
        ),
      ]);
      return {
        tables: tables.rows as Record<string, unknown>[],
        columns: columns.rows as Record<string, unknown>[],
        constraints: constraints.rows as Record<string, unknown>[],
      };
    });
    const primaryByTable = new Map<string, Set<string>>();
    const foreignByTable = new Map<string, Array<{ name: string; column: string; referencedTable: string; referencedColumn: string; onUpdate: string; onDelete: string }>>();
    for (const constraint of data.constraints) {
      const table = String(constraint.table_name ?? '');
      const column = String(constraint.column_name ?? '');
      if (!table || !column) continue;
      if (constraint.constraint_type === 'p') {
        const keys = primaryByTable.get(table) ?? new Set<string>(); keys.add(column); primaryByTable.set(table, keys);
      } else if (constraint.constraint_type === 'f' && constraint.foreign_table_name && constraint.foreign_column_name) {
        const foreignKeys = foreignByTable.get(table) ?? [];
        foreignKeys.push({
          name: String(constraint.constraint_name ?? ''), column,
          referencedTable: String(constraint.foreign_table_name), referencedColumn: String(constraint.foreign_column_name),
          onUpdate: String(constraint.update_rule ?? 'NO ACTION'), onDelete: String(constraint.delete_rule ?? 'NO ACTION'),
        });
        foreignByTable.set(table, foreignKeys);
      }
    }
    const byTable = new Map<string, Array<Record<string, unknown>>>();
    for (const column of data.columns) {
      const table = String(column.table_name ?? '');
      const list = byTable.get(table) ?? [];
      list.push({
        name: String(column.column_name ?? ''),
        type: String(column.data_type ?? ''),
        nullable: String(column.is_nullable ?? '') === 'YES',
        default: column.column_default ? String(column.column_default) : null,
        primaryKey: primaryByTable.get(table)?.has(String(column.column_name ?? '')) ?? false,
        // Nhãn tiếng Việt từ từ điển dữ liệu (dùng cho sơ đồ quan hệ, gợi ý SQL)
        comment: COLUMN_COMMENTS[table]?.[String(column.column_name ?? '')] ?? COLUMN_COMMENTS_COMMON[String(column.column_name ?? '')] ?? '',
      });
      byTable.set(table, list);
    }
    return {
      tables: data.tables.map((table) => {
        const name = String(table.name ?? '');
        return {
          name,
          comment: TABLE_COMMENTS[name] ?? '',
          columns: byTable.get(name) ?? [],
          primaryKey: [...(primaryByTable.get(name) ?? [])],
          foreignKeys: foreignByTable.get(name) ?? [],
        };
      }),
    };
  }

  async query(user: AccessContext, statement: string, meta: ClientMeta): Promise<SqlQueryResult> {
    this.assertAdmin(user);
    const validated = validateSql(statement, 'READ');
    const started = Date.now();
    const { result, rows, truncated } = await this.readRows(validated.statement, PREVIEW_ROWS);
    const display = displayRows(rows);
    const columns = result.fields?.map((f) => f.name) ?? Object.keys(display[0] ?? {});
    const response = {
      operation: validated.operation,
      columns,
      rows: display,
      rowCount: display.length,
      truncated,
      elapsedMs: Date.now() - started,
    };
    this.auditSql(user, meta, 'QUERY', validated.statement, { operation: validated.operation, rows: response.rowCount, truncated, elapsedMs: response.elapsedMs });
    return response;
  }

  async execute(user: AccessContext, statement: string, reason: string, confirm: string, meta: ClientMeta) {
    this.assertAdmin(user);
    const validated = validateSql(statement, 'WRITE');
    if (String(confirm ?? '').trim().toUpperCase() !== WRITE_CONFIRM_TEXT) {
      throw new BadRequestException(`Hãy gõ đúng "${WRITE_CONFIRM_TEXT}" để xác nhận thao tác ghi`);
    }
    const cleanReason = String(reason ?? '').trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      throw new BadRequestException('Vui lòng nêu lý do từ 5 đến 500 ký tự trước khi thay đổi dữ liệu');
    }

    const started = Date.now();
    const result = await this.db.withClient(async (client) => this.executeWrite(client, validated.statement));
    const affected = Math.max(0, result.rowCount ?? 0);
    const elapsedMs = Date.now() - started;
    this.auditSql(user, meta, 'EXECUTE', validated.statement, {
      operation: validated.operation,
      affectedRows: affected,
      reason: cleanReason,
      elapsedMs,
    });
    return { operation: validated.operation, affectedRows: affected, elapsedMs, message: `Đã thực thi ${validated.operation}: tác động ${affected} dòng` };
  }

  private async executeWrite(client: PoolClient, statement: string): Promise<PgResult> {
    await client.query('begin');
    try {
      await client.query(`set local statement_timeout = '${STATEMENT_TIMEOUT_MS}ms'`);
      await client.query(`set local lock_timeout = '${LOCK_TIMEOUT_MS}ms'`);
      const result = (await client.query(statement)) as PgResult;
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    }
  }

  async export(user: AccessContext, statement: string, format: ExportFormat, meta: ClientMeta): Promise<{ buffer: Buffer; fileName: string; mime: string }> {
    this.assertAdmin(user);
    const validated = validateSql(statement, 'READ');
    if (!['xlsx', 'csv', 'json'].includes(format)) throw new BadRequestException('Định dạng xuất chỉ hỗ trợ Excel, CSV hoặc JSON');
    const started = Date.now();
    const { result, rows, truncated } = await this.readRows(validated.statement, EXPORT_ROWS);
    if (truncated) throw new BadRequestException(`Kết quả vượt quá ${EXPORT_ROWS.toLocaleString('vi-VN')} dòng; hãy thêm điều kiện WHERE hoặc LIMIT để xuất nhỏ hơn`);
    const display = displayRows(rows);
    const columns = result.fields?.map((f) => f.name) ?? Object.keys(display[0] ?? {});
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let buffer: Buffer;
    let mime: string;
    let extension: string;

    if (format === 'xlsx') {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'QLBS SQL Console';
      workbook.created = new Date();
      const sheet = workbook.addWorksheet('Kết quả');
      sheet.addRow(columns);
      const header = sheet.getRow(1);
      header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } };
      header.alignment = { vertical: 'middle' };
      for (const row of display) sheet.addRow(columns.map((column) => excelCell(row[column])));
      sheet.views = [{ state: 'frozen', ySplit: 1 }];
      sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + Math.min(columns.length, 26))}1` };
      for (let col = 1; col <= columns.length; col++) {
        const width = Math.min(45, Math.max(12, String(columns[col - 1] ?? '').length + 2));
        sheet.getColumn(col).width = width;
      }
      buffer = Buffer.from(await workbook.xlsx.writeBuffer());
      mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      extension = 'xlsx';
    } else if (format === 'csv') {
      buffer = Buffer.from(`\uFEFF${[columns.map(csvCell).join(','), ...display.map((row) => columns.map((column) => csvCell(row[column])).join(','))].join('\r\n')}`, 'utf8');
      mime = 'text/csv; charset=utf-8';
      extension = 'csv';
    } else {
      buffer = Buffer.from(JSON.stringify({ exportedAt: new Date().toISOString(), columns, rows: display }, null, 2), 'utf8');
      mime = 'application/json; charset=utf-8';
      extension = 'json';
    }

    this.auditSql(user, meta, 'EXPORT', validated.statement, {
      operation: validated.operation,
      format,
      rows: display.length,
      elapsedMs: Date.now() - started,
    });
    return { buffer, fileName: `sql-console-${stamp}.${extension}`, mime };
  }
}
