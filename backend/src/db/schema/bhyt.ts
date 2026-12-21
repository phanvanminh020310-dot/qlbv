import { boolean, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { users } from './system';
/** Danh mục BHYT — Mã ICD10. Bảng khác liên kết qua id hoặc code_normalized (duy nhất, có chỉ mục). */
export const icd10Codes = pgTable('icd10_codes', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  codeNormalized: text('code_normalized').notNull(),
  name: text('name').notNull(),
  nameNormalized: text('name_normalized').notNull().default(''),
  chapterCode: text('chapter_code').notNull().default(''),
  chapterName: text('chapter_name').notNull().default(''),
  blockCode: text('block_code').notNull().default(''),
  parentCode: text('parent_code'),
  level: integer('level').notNull().default(1),
  isLeaf: boolean('is_leaf').notNull().default(true),
  marker: text('marker').notNull().default(''),
  active: boolean('active').notNull().default(true),
  source: text('source').notNull().default(''),
  version: text('version').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('icd10_codes_code_normalized_uq').on(t.codeNormalized),
  index('icd10_codes_chapter_code_idx').on(t.chapterCode, t.codeNormalized),
  index('icd10_codes_parent_idx').on(t.parentCode),
  index('icd10_codes_active_code_idx').on(t.active, t.codeNormalized),
]);

/** Phân hệ BHYT — phiên làm việc (đợt nhập Excel cảnh báo BHYT). */
export const bhytSessions = pgTable('bhyt_sessions', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  note: text('note').notNull().default(''),
  fileName: text('file_name').notNull().default(''),
  sheetName: text('sheet_name').notNull().default(''),
  sheetNames: jsonb('sheet_names').notNull().default([]),
  importedAt: timestamp('imported_at', { withTimezone: true }),
  totalCases: integer('total_cases').notNull().default(0),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/** Ca lỗi BHYT: DANG_XU_LY → DA_XAC_NHAN_LOI → CHO_DOI_CHIEU → DA_KET_THUC (hoàn lùi từng bước). */
export const bhytCases = pgTable('bhyt_cases', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id').notNull().references(() => bhytSessions.id, { onDelete: 'cascade' }),
  maLk: text('ma_lk').notNull(),
  maThuoc: text('ma_thuoc').notNull().default(''),
  tenHoatChat: text('ten_hoat_chat').notNull().default(''),
  tenThuoc: text('ten_thuoc').notNull().default(''),
  maBenhHis: text('ma_benh_his').notNull().default(''),
  maBenhYeuCau: text('ma_benh_yeu_cau').notNull().default(''),
  maLoi: text('ma_loi').notNull().default(''),
  moTa: text('mo_ta').notNull().default(''),
  sourceSheet: text('source_sheet').notNull().default(''),
  status: text('status').notNull().default('DANG_XU_LY'),
  assigneeId: integer('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  assignedAt: timestamp('assigned_at', { withTimezone: true }),
  assignedBy: integer('assigned_by').references(() => users.id, { onDelete: 'set null' }),
  confirmedErrorAt: timestamp('confirmed_error_at', { withTimezone: true }),
  confirmedErrorBy: integer('confirmed_error_by').references(() => users.id, { onDelete: 'set null' }),
  fixedAt: timestamp('fixed_at', { withTimezone: true }),
  fixedBy: integer('fixed_by').references(() => users.id, { onDelete: 'set null' }),
  reconciledAt: timestamp('reconciled_at', { withTimezone: true }),
  reconciledBy: integer('reconciled_by').references(() => users.id, { onDelete: 'set null' }),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('bhyt_cases_session_status_idx').on(t.sessionId, t.status),
  index('bhyt_cases_assignee_status_idx').on(t.assigneeId, t.status),
  index('bhyt_cases_ma_lk_idx').on(t.maLk),
  index('bhyt_cases_ma_loi_idx').on(t.maLoi),
  index('bhyt_cases_created_at_idx').on(t.createdAt),
  index('bhyt_cases_session_source_sheet_idx').on(t.sessionId, t.sourceSheet),
]);

/** Lịch sử ca: nhập, gán, chuyển trạng thái, hoàn lùi, ghi chú. */
export const bhytCaseEvents = pgTable('bhyt_case_events', {
  id: serial('id').primaryKey(),
  caseId: integer('case_id').notNull().references(() => bhytCases.id, { onDelete: 'cascade' }),
  eventType: text('event_type').notNull(),
  fromStatus: text('from_status'),
  toStatus: text('to_status'),
  assigneeId: integer('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: text('actor_name').notNull().default(''),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('bhyt_case_events_case_idx').on(t.caseId, t.createdAt)]);

/** Cấu hình nhập Excel mặc định: user_id NULL = toàn cục, có user_id = của riêng người dùng. */
export const bhytImportConfigs = pgTable('bhyt_import_configs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
  sheetName: text('sheet_name').notNull().default('WARN_DM07'),
  columnMapping: jsonb('column_mapping').notNull().default({}),
  sheets: jsonb('sheets').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
