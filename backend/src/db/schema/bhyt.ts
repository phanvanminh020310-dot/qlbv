import { boolean, index, integer, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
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
