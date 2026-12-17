/**
 * Phân hệ TỔNG HỢP QUÂN SỐ HẰNG NGÀY — số hóa sổ giấy.
 * Dòng = loại nhân viên (danh mục employee_types), cột = khoa/phòng (departments).
 * Tổng quân số do server tự tính; người vắng chọn từ nhân viên của khoa.
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { departments, employeeTypes } from './org';
import { users } from './system';

export const dailyStrengthDays = pgTable('daily_strength_days', {
  id: serial('id').primaryKey(),
  reportDate: date('report_date').notNull(),
  note: text('note').default('').notNull(),
  confirmedBy: integer('confirmed_by').references(() => users.id, { onDelete: 'set null' }),
  confirmedName: text('confirmed_name').default('').notNull(),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex('daily_strength_days_date_uq').on(t.reportDate)]);

export const dailyStrengthEntries = pgTable('daily_strength_entries', {
  id: serial('id').primaryKey(),
  dayId: integer('day_id').notNull().references(() => dailyStrengthDays.id, { onDelete: 'cascade' }),
  departmentId: integer('department_id').notNull().references(() => departments.id, { onDelete: 'restrict' }),
  totalStrength: integer('total_strength').default(0).notNull(),
  signedBy: integer('signed_by').references(() => users.id, { onDelete: 'set null' }),
  signedName: text('signed_name').default('').notNull(),
  signedTitle: text('signed_title').default('').notNull(),
  signedAt: timestamp('signed_at', { withTimezone: true }),
  signHash: text('sign_hash').default('').notNull(),
  signIp: text('sign_ip').default('').notNull(),
  signNote: text('sign_note').default('').notNull(),
  /** Số đã bị sửa sau khi ký (chữ ký không còn hiệu lực) */
  changedAfterSign: boolean('changed_after_sign').default(false).notNull(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('daily_strength_entries_day_dept_uq').on(t.dayId, t.departmentId),
  index('daily_strength_entries_dept_idx').on(t.departmentId),
  check('daily_strength_entries_total_ck', sql`${t.totalStrength} >= 0`),
]);

export const dailyStrengthEntryTypes = pgTable('daily_strength_entry_types', {
  id: serial('id').primaryKey(),
  entryId: integer('entry_id').notNull().references(() => dailyStrengthEntries.id, { onDelete: 'cascade' }),
  employeeTypeId: integer('employee_type_id').references(() => employeeTypes.id, { onDelete: 'set null' }),
  typeCode: text('type_code').default('').notNull(),
  typeName: text('type_name').default('').notNull(),
  quantity: integer('quantity').default(0).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
}, (t) => [
  uniqueIndex('daily_strength_entry_types_uq').on(t.entryId, t.employeeTypeId),
  check('daily_strength_entry_types_qty_ck', sql`${t.quantity} >= 0`),
]);

export const dailyStrengthColumns = pgTable('daily_strength_columns', {
  id: serial('id').primaryKey(),
  departmentId: integer('department_id').notNull().references(() => departments.id, { onDelete: 'cascade' }),
  label: text('label').default('').notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  active: boolean('active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex('daily_strength_columns_dept_uq').on(t.departmentId)]);

export const dailyStrengthAbsences = pgTable('daily_strength_absences', {
  id: serial('id').primaryKey(),
  entryId: integer('entry_id').notNull().references(() => dailyStrengthEntries.id, { onDelete: 'cascade' }),
  category: text('category').notNull(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  personName: text('person_name').default('').notNull(),
  personTitle: text('person_title').default('').notNull(),
  detailReason: text('detail_reason').default('').notNull(),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('daily_strength_absences_entry_user_uq').on(t.entryId, t.userId),
  index('daily_strength_absences_user_idx').on(t.userId),
]);

export const dailyStrengthUnlocks = pgTable('daily_strength_unlocks', {
  id: serial('id').primaryKey(),
  dayId: integer('day_id').notNull().references(() => dailyStrengthDays.id, { onDelete: 'cascade' }),
  departmentId: integer('department_id').references(() => departments.id, { onDelete: 'cascade' }),
  unlockedBy: integer('unlocked_by').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason').default('').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('daily_strength_unlocks_day_idx').on(t.dayId, t.expiresAt)]);

export const dailyStrengthAudits = pgTable('daily_strength_audits', {
  id: serial('id').primaryKey(),
  dayId: integer('day_id').references(() => dailyStrengthDays.id, { onDelete: 'set null' }),
  departmentId: integer('department_id'),
  action: text('action').notNull(),
  detail: text('detail').default('').notNull(),
  actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
  actorName: text('actor_name').default('').notNull(),
  ip: text('ip').default('').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('daily_strength_audits_day_idx').on(t.dayId, t.createdAt)]);
