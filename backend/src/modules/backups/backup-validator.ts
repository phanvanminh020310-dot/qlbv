/**
 * Kiểm tra fail-closed trước khi import/phục hồi một bản sao lưu QLBS.
 *
 * Mục tiêu thương mại: bản nâng cấp không được âm thầm bỏ bảng/cột lạ hoặc
 * làm rỗng bảng đang có dữ liệu chỉ vì backup thiếu bảng đó. Validator chỉ
 * đọc cấu trúc và số lượng, không ghi log nội dung bản ghi.
 */

export interface BackupPayload {
  format?: string;
  version?: number;
  createdAt?: string;
  tables: Record<string, Record<string, unknown>[]>;
  counts?: Record<string, number>;
}

export interface BackupSchemaColumn {
  column_name: string;
  is_generated?: string;
}

export interface BackupValidationReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: Record<string, number>;
  totalRows: number;
  unknownTables: string[];
  unknownColumns: string[];
  missingTables: string[];
  /** Cột thực sự xuất hiện ở bất kỳ dòng nào, không chỉ mẫu đầu tiên. */
  presentColumns: Record<string, string[]>;
}

export interface BackupValidationOptions {
  /** Bảng hệ thống không bao giờ ghi đè, ví dụ lịch sử migration. */
  neverRestore?: ReadonlySet<string>;
  /**
   * Số dòng hiện tại của các bảng đích. Bảng thiếu trong backup chỉ được
   * phép khi bảng đích đang trống; thiếu thông tin này thì coi như không an toàn.
   */
  currentRowCounts?: Readonly<Record<string, number>>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateBackupForRestore(
  data: BackupPayload,
  schema: ReadonlyMap<string, readonly BackupSchemaColumn[]>,
  options: BackupValidationOptions = {},
): BackupValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const counts: Record<string, number> = {};
  const unknownTables: string[] = [];
  const unknownColumns: string[] = [];
  const missingTables: string[] = [];
  const presentColumns: Record<string, string[]> = {};
  const neverRestore = options.neverRestore ?? new Set<string>();
  let totalRows = 0;

  if (!isPlainRecord(data) || !isPlainRecord(data.tables)) {
    return {
      ok: false,
      errors: ['Tệp không phải bản sao lưu QLBS hợp lệ'],
      warnings,
      counts,
      totalRows,
      unknownTables,
      unknownColumns,
      missingTables,
      presentColumns,
    };
  }

  if (data.format !== 'qlbs-backup') {
    errors.push('Định dạng sao lưu không phải qlbs-backup');
  }
  if ((data.version ?? 1) < 2) {
    errors.push('Phiên bản sao lưu quá cũ, không đủ dữ liệu để phục hồi an toàn');
  }

  for (const [table, rows] of Object.entries(data.tables)) {
    if (!Array.isArray(rows)) {
      errors.push(`Bảng ${table} trong bản sao lưu không phải danh sách`);
      counts[table] = 0;
      presentColumns[table] = [];
      continue;
    }

    counts[table] = rows.length;
    totalRows += rows.length;

    const columns = schema.get(table);
    if (!columns && !neverRestore.has(table)) {
      unknownTables.push(table);
    }

    const knownColumns = new Set((columns ?? []).map((column) => column.column_name));
    const generatedColumns = new Set(
      (columns ?? [])
        .filter((column) => column.is_generated === 'ALWAYS')
        .map((column) => column.column_name),
    );
    const present = new Set<string>();
    const unknownForTable = new Set<string>();
    const generatedPresent = new Set<string>();

    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      if (!isPlainRecord(row)) {
        errors.push(`Bảng ${table} có dòng ${index + 1} không phải đối tượng`);
        continue;
      }
      for (const column of Object.keys(row)) {
        present.add(column);
        if (columns && !knownColumns.has(column)) unknownForTable.add(column);
        if (generatedColumns.has(column)) generatedPresent.add(column);
      }
    }

    presentColumns[table] = [...present].sort();
    for (const column of [...unknownForTable].sort()) {
      unknownColumns.push(`${table}.${column}`);
    }
    for (const column of [...generatedPresent].sort()) {
      warnings.push(`Cột sinh tự động ${table}.${column} sẽ được tính lại khi phục hồi`);
    }
  }

  if (unknownTables.length) {
    errors.push(`Bản sao lưu chứa bảng không có trong schema đích: ${unknownTables.sort().join(', ')}`);
  }
  if (unknownColumns.length) {
    errors.push(`Bản sao lưu chứa cột không có trong schema đích: ${unknownColumns.sort().join(', ')}`);
  }

  for (const table of schema.keys()) {
    if (neverRestore.has(table) || Object.prototype.hasOwnProperty.call(data.tables, table)) continue;
    missingTables.push(table);
    const currentRows = options.currentRowCounts?.[table];
    if (currentRows === undefined) {
      errors.push(`Bản sao lưu thiếu bảng ${table} và chưa xác minh được bảng đích đang trống`);
    } else if (currentRows > 0) {
      errors.push(
        `Bản sao lưu thiếu bảng ${table} trong khi bảng đích đang có ${currentRows} dòng; phục hồi sẽ làm mất dữ liệu`,
      );
    } else {
      warnings.push(`Bản sao lưu thiếu bảng mới ${table}; bảng đích đang trống nên có thể tiếp tục`);
    }
  }

  if (data.counts !== undefined) {
    if (!isPlainRecord(data.counts)) {
      errors.push('Trường counts trong bản sao lưu không hợp lệ');
    } else {
      const declaredTables = new Set(Object.keys(data.counts));
      for (const table of Object.keys(data.tables)) {
        if (!declaredTables.has(table)) {
          errors.push(`Trường counts thiếu bảng ${table}`);
        } else if (data.counts[table] !== counts[table]) {
          errors.push(
            `Số dòng khai báo của bảng ${table} là ${String(data.counts[table])}, thực tế là ${counts[table]}`,
          );
        }
      }
      for (const table of declaredTables) {
        if (!Object.prototype.hasOwnProperty.call(data.tables, table)) {
          errors.push(`Trường counts chứa bảng lạ ${table}`);
        }
      }
    }
  } else if ((data.version ?? 1) >= 3) {
    errors.push('Bản sao lưu phiên bản 3 thiếu trường counts để đối chiếu');
  } else {
    warnings.push('Bản sao lưu cũ không có trường counts để đối chiếu');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    counts,
    totalRows,
    unknownTables: unknownTables.sort(),
    unknownColumns: unknownColumns.sort(),
    missingTables: missingTables.sort(),
    presentColumns,
  };
}
