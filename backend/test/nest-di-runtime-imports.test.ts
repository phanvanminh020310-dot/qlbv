import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { test } from 'node:test';

/**
 * Nest tiêm phụ thuộc theo KIỂU tham số constructor (emitDecoratorMetadata). Nếu kiểu đó được nhập bằng
 * `import type { X }` hoặc `import { type X }`, TypeScript xoá import khi biên dịch → metadata thành `Object`
 * và API SẬP ngay khi khởi động ("Nest can't resolve dependencies of … (?)"), cổng 4000 không mở.
 * Bộ test chạy bằng tsx/esbuild (không phát metadata) nên lỗi này không lộ ở test khác — kiểm tra tĩnh tại đây.
 */
const SRC = resolve(__dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

export function typeOnlyInjections(source: string): string[] {
  if (!/@(Injectable|Controller|Processor|WebSocketGateway|Resolver)\(/.test(source)) return [];
  const typeOnly = new Set<string>();
  for (const match of source.matchAll(/import\s+type\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) if (part.trim()) typeOnly.add(part.trim().split(/\s+as\s+/).pop()!.trim());
  }
  for (const match of source.matchAll(/import\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(',')) {
      const item = part.trim();
      if (item.startsWith('type ')) typeOnly.add(item.slice(5).split(/\s+as\s+/).pop()!.trim());
    }
  }
  const found: string[] = [];
  for (const ctor of source.matchAll(/constructor\s*\(([\s\S]*?)\)\s*\{/g)) {
    // bỏ tham số có @Inject(TOKEN) — Nest dùng token, không dùng kiểu
    for (const param of ctor[1].split(/,(?![^<]*>)/)) {
      if (/@Inject\(/.test(param)) continue;
      const type = /:\s*([A-Z]\w*)/.exec(param)?.[1];
      if (type && typeOnly.has(type)) found.push(type);
    }
  }
  return found;
}

test('phát hiện đúng kiểu import type được tiêm qua constructor', () => {
  const broken = "import { Injectable } from '@nestjs/common';\nimport type { DbService } from '../db';\n@Injectable()\nexport class A { constructor(private readonly db: DbService) {} }";
  assert.deepEqual(typeOnlyInjections(broken), ['DbService']);
  const inline = "import { Injectable } from '@nestjs/common';\nimport { type DbService, Executor } from '../db';\n@Injectable()\nexport class A { constructor(private readonly db: DbService) {} }";
  assert.deepEqual(typeOnlyInjections(inline), ['DbService']);
  const ok = "import { Injectable } from '@nestjs/common';\nimport { DbService, type Executor } from '../db';\n@Injectable()\nexport class A { constructor(private readonly db: DbService) {} run(x: Executor) {} }";
  assert.deepEqual(typeOnlyInjections(ok), []);
});

test('mọi service/controller Nest nhập kiểu phụ thuộc bằng import thường (không import type) → API khởi động được', () => {
  const problems = files(SRC).flatMap((path) => typeOnlyInjections(readFileSync(path, 'utf8')).map((type) => `${relative(SRC, path)}: ${type}`));
  assert.deepEqual(problems, [], `Các phụ thuộc bị nhập bằng import type (API sẽ sập khi khởi động):\n${problems.join('\n')}`);
});
