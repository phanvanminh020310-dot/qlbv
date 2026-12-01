import { BadRequestException } from '@nestjs/common';
import { DOMParser, XMLSerializer, onErrorStopParsing } from '@xmldom/xmldom';
import JSZip from 'jszip';
import { posix } from 'node:path';
import { normalizeKey, readTabularSheet } from '../users/user-import.parser';
import { parseDsMay, registerCodeHeader } from './ds-may';

const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function columnName(index: number): string {
  let result = '';
  for (let i = index + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    result = String.fromCharCode(65 + ((i - 1) % 26)) + result;
  }
  return result;
}

/** Chỉ thay phần XML của DSMay trong gói gốc để giữ nguyên VBA, liên kết và công thức. */
export async function keyedWorkbook(buf: Buffer, fileName: string) {
  const { grid, sheet } = await readTabularSheet(buf, fileName, 'DSMay');
  if (normalizeKey(sheet) !== 'dsmay') throw new BadRequestException('Không tìm thấy sheet DSMay.');
  const data = parseDsMay(grid);
  const zip = await JSZip.loadAsync(buf);
  const parse = async (path: string) => {
    const xml = await zip.file(path)?.async('string');
    if (!xml) throw new BadRequestException('Thiếu thành phần Excel: ' + path);
    return new DOMParser({ onError: onErrorStopParsing }).parseFromString(xml, 'application/xml');
  };
  const book = await parse('xl/workbook.xml');
  const target = Array.from(book.getElementsByTagNameNS(spreadsheet, 'sheet')).find(
    (s) => s.getAttribute('name') === sheet,
  );
  const relId = target?.getAttributeNS(relationships, 'id');
  const rels = await parse('xl/_rels/workbook.xml.rels');
  const ref = Array.from(rels.getElementsByTagNameNS('*', 'Relationship'))
    .find((r) => r.getAttribute('Id') === relId)
    ?.getAttribute('Target');
  if (!ref) throw new BadRequestException('Không xác định được vị trí sheet DSMay.');
  const path = ref.startsWith('/') ? ref.slice(1) : posix.join('xl', ref);
  const doc = await parse(path);
  const col = columnName(data.codeIndex >= 0 ? data.codeIndex : data.width);
  const byLine = new Map(data.rows.map((row) => [row.line, row.code]));
  byLine.set(data.headerLine, registerCodeHeader);
  for (const row of Array.from(doc.getElementsByTagNameNS(spreadsheet, 'row'))) {
    const line = Number(row.getAttribute('r'));
    const value = byLine.get(line);
    if (!value) continue;
    const address = col + line;
    const existing = Array.from(row.getElementsByTagNameNS(spreadsheet, 'c')).find(
      (c) => c.getAttribute('r') === address,
    );
    if (existing && grid[line - 1]?.[data.codeIndex]) continue;
    const cell = doc.createElementNS(spreadsheet, 'c');
    cell.setAttribute('r', address);
    cell.setAttribute('t', 'inlineStr');
    const inline = doc.createElementNS(spreadsheet, 'is');
    const text = doc.createElementNS(spreadsheet, 't');
    text.textContent = value;
    inline.appendChild(text);
    cell.appendChild(inline);
    if (existing) row.replaceChild(cell, existing);
    else {
      // A keyed sheet can have blank codes followed by more columns.
      const after = Array.from(row.getElementsByTagNameNS(spreadsheet, 'c')).find((c) => {
        const letters = c.getAttribute('r')?.replace(/\d+$/, '') ?? '';
        return letters.length > col.length || (letters.length === col.length && letters > col);
      });
      row.insertBefore(cell, after ?? row.getElementsByTagNameNS(spreadsheet, 'extLst')[0] ?? null);
    }
    row.removeAttribute('spans');
  }
  if (data.codeIndex < 0) {
    const dim = doc.getElementsByTagNameNS(spreadsheet, 'dimension')[0];
    const range = dim?.getAttribute('ref') ?? 'A1';
    const end = Number(range.split(':').at(-1)?.match(/\d+$/)?.[0]) || 1;
    dim?.setAttribute('ref', range.split(':')[0] + ':' + col + Math.max(end, grid.length));
  }
  zip.file(path, new XMLSerializer().serializeToString(doc), { createFolders: false });
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
