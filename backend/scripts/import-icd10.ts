/** Nạp danh mục ICD10 từ CSV (MA_BENH,TEN_BENH). Dùng: npx tsx scripts/import-icd10.ts <file.csv> [version] */
import 'dotenv/config';
import * as fs from 'fs';
import { Client } from 'pg';
import { parseIcd10 } from '../src/modules/icd10/icd10.util';

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
async function main() {
  const file = process.argv[2]; const version = process.argv[3] ?? 'ICD10_DATA.csv';
  if (!file) throw new Error('Thiếu đường dẫn CSV');
  const raw = parseCsv(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const header = raw[0].map((h) => h.trim().toUpperCase());
  const ci = header.indexOf('MA_BENH'), ni = header.indexOf('TEN_BENH');
  if (ci < 0 || ni < 0) throw new Error('CSV phải có cột MA_BENH,TEN_BENH');
  const seen = new Set<string>(); const parsed: any[] = []; const skipped: string[] = [];
  for (const r of raw.slice(1)) {
    if (!r[ci]?.trim() && !r[ni]?.trim()) continue;
    const p = parseIcd10(r[ci] ?? '', r[ni] ?? '');
    if (!p) { skipped.push(`${r[ci]},${r[ni]}`); continue; }
    if (seen.has(p.codeNormalized)) { skipped.push(`trùng ${p.codeNormalized}`); continue; }
    seen.add(p.codeNormalized); parsed.push(p);
  }
  const parents = new Set(parsed.map((p) => p.parentCode).filter(Boolean));
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < parsed.length; i += 500) {
      const batch = parsed.slice(i, i + 500);
      const values: any[] = []; const tuples = batch.map((p, j) => {
        const b = j * 14;
        values.push(p.code, p.codeNormalized, p.name, p.nameNormalized, p.chapterCode, p.chapterName,
          p.blockCode, p.parentCode, p.level, !parents.has(p.codeNormalized), p.marker, true,
          'ICD10_DATA.csv', version);
        return `(${Array.from({ length: 14 }, (_, k) => `$${b + k + 1}`).join(',')})`;
      });
      await client.query(`INSERT INTO icd10_codes
        (code,code_normalized,name,name_normalized,chapter_code,chapter_name,block_code,parent_code,level,is_leaf,marker,active,source,version)
        VALUES ${tuples.join(',')}
        ON CONFLICT (code_normalized) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name,
          name_normalized=EXCLUDED.name_normalized,chapter_code=EXCLUDED.chapter_code,chapter_name=EXCLUDED.chapter_name,
          block_code=EXCLUDED.block_code,parent_code=EXCLUDED.parent_code,level=EXCLUDED.level,is_leaf=EXCLUDED.is_leaf,
          marker=EXCLUDED.marker,active=true,source=EXCLUDED.source,version=EXCLUDED.version,updated_at=now()`, values);
    }
    await client.query('COMMIT');
    const { rows } = await client.query('SELECT count(*)::int AS total FROM icd10_codes');
    console.log(JSON.stringify({ file, read: raw.length - 1, imported: parsed.length, skipped: skipped.length, skippedSample: skipped.slice(0, 10), totalInDb: rows[0].total }));
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { await client.end(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
