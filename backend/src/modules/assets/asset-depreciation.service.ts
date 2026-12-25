/**
 * Kỳ khấu hao / hao mòn: xem trước → chốt (ghi sổ từng tài sản, cộng luỹ kế) → huỷ kỳ gần nhất nếu cần.
 * Kỳ năm 'YYYY' tính theo quy định có hiệu lực của năm đó (xem depreciation-policy.ts); kỳ tháng 'YYYY-MM' cho khấu hao theo tháng.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm';
import * as ExcelJS from 'exceljs';
import type { AccessContext } from '../../common/types/access-context';
import { DbService, type Executor } from '../../db/db.service';
import { assetBooks, assetCategories, assetDepreciationLines, assetDepreciationPolicies, assetDepreciationRules, assetDepreciationRuns, assets, departments } from '../../db/schema';
import { ACTIVE_STATUSES } from './asset-constants';
import { amountForPeriod, bookValueOf, METHOD_LABEL, periodEnd, previousPeriod } from './depreciation';
import { PolicyBook, toWearAsset } from './depreciation-policy';
import { AssetsService, todayISO, type AssetRow } from './assets.service';

const periodType = (p: string): 'YEARLY' | 'MONTHLY' => {
  if (/^\d{4}$/.test(p)) return 'YEARLY';
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p)) return 'MONTHLY';
  throw new BadRequestException('Kỳ không hợp lệ — dùng YYYY (năm) hoặc YYYY-MM (tháng)');
};

/** Kỳ cuối cùng đã nằm trong số dư đầu kỳ */
function coveredByOpening(a: AssetRow, type: 'YEARLY' | 'MONTHLY'): string {
  if (!a.openingDate || !(a.openingAccumulated > 0)) return '';
  const p = type === 'YEARLY' ? a.openingDate.slice(0, 4) : a.openingDate.slice(0, 7);
  return periodEnd(p) === a.openingDate ? p : previousPeriod(p);
}

const EMPTY_SKIPPED = { done: 0, notStarted: 0, fullyDepreciated: 0, noStartDate: 0, noCost: 0, belowThreshold: 0 };

export interface PreviewLine {
  assetId: number;
  code: string;
  name: string;
  method: string;
  costBasis: number;
  amount: number;
  accumulatedBefore: number;
  accumulatedAfter: number;
  bookValueAfter: number;
  departmentId: number | null;
  categoryId: number | null;
  catchUp: number;
  policyId: number | null;
  ruleName: string;
  rate: number;
  warning?: string;
}

@Injectable()
export class AssetDepreciationService {
  constructor(
    private readonly db: DbService,
    private readonly assetsService: AssetsService,
  ) {}

  /** Hao mòn năm: gồm cả các năm trước chưa chốt (truy tính) để luỹ kế đúng ngay từ lần chốt đầu tiên */
  private async computeYear(executor: Executor, rows: AssetRow[], period: string) {
    const book = await PolicyBook.load(executor);
    const year = Number(period);
    const lines: PreviewLine[] = [];
    const skipped = { ...EMPTY_SKIPPED };
    const used = new Map<number, unknown>();
    let broken = 0;
    for (const a of rows) {
      if (!(a.originalCost > 0)) { skipped.noCost++; continue; }
      const startDate = a.depreciationStartDate ?? a.inUseDate ?? a.acquisitionDate;
      if (!startDate) { skipped.noStartDate++; continue; }
      if (startDate > `${year}-12-31`) { skipped.notStarted++; continue; }
      const asset = toWearAsset(a, startDate);
      if (asset.doneYear && Number(asset.doneYear) >= year) { skipped.done++; continue; }
      if (a.kind === 'CCDC' || book.belowThreshold(asset, year)) { skipped.belowThreshold++; continue; }
      const years = book.wear(asset, year);
      const last = years.at(-1);
      if (!last) { skipped.fullyDepreciated++; continue; }
      // Đã hết hao mòn từ trước: vẫn ghi luỹ kế truy tính, mức của năm nay bằng 0.
      const amount = last.year === year ? last.amount : 0;
      const catchUp = last.accumulated - asset.accumulated - amount;
      const t = book.terms(asset, year);
      if (t.policy) used.set(t.policy.id, t.policy);
      const notes: string[] = [];
      if (catchUp > 0) {
        const first = years[0]!.year;
        const to = last.year === year ? year - 1 : last.year;
        notes.push(`Gồm hao mòn ${first === to ? `năm ${first}` : `${first}–${to}`} chưa chốt`);
      }
      if (a.status === 'HONG') { notes.push('Đang hỏng: nếu không còn dùng được thì không tính hao mòn'); broken++; }
      lines.push({
        assetId: a.id, code: a.code, name: a.name, method: a.depreciationMethod, costBasis: a.originalCost, amount,
        accumulatedBefore: asset.accumulated + catchUp, accumulatedAfter: last.accumulated, bookValueAfter: last.bookValue,
        departmentId: a.departmentId, categoryId: a.categoryId, catchUp, policyId: t.policy?.id ?? null, ruleName: t.ruleName, rate: Number(t.rate.toFixed(3)),
        warning: notes.length ? notes.join(' · ') : undefined,
      });
    }
    const caught = lines.filter((l) => l.catchUp > 0).length;
    const warnings: string[] = [];
    if (caught) warnings.push(`${caught} tài sản chưa có luỹ kế các năm trước: phần mềm tự tính bù từ năm đưa vào sử dụng. Nếu sổ kế toán có số khác, hãy nhập "Hao mòn luỹ kế đầu kỳ" cho tài sản trước khi chốt.`);
    if (skipped.noCost) warnings.push(`${skipped.noCost} tài sản chưa có nguyên giá nên chưa tính được.`);
    if (broken) warnings.push(`${broken} tài sản đang hỏng vẫn được tính: hãy kiểm tra lại nếu không còn sử dụng được.`);
    return {
      period, periodType: 'YEARLY' as const, lines, skipped, warnings, policies: [...used.values()],
      total: lines.reduce((s, l) => s + l.amount, 0), catchUpTotal: lines.reduce((s, l) => s + l.catchUp, 0),
    };
  }

  private async compute(executor: Executor, period: string, lock = false, bookId?: number | null) {
    const type = periodType(period);
    if (period > (type === 'YEARLY' ? todayISO().slice(0, 4) : todayISO().slice(0, 7))) {
      throw new BadRequestException('Không tính khấu hao cho kỳ trong tương lai');
    }
    const methods = type === 'YEARLY' ? ['STRAIGHT_LINE_YEARLY'] : ['STRAIGHT_LINE_MONTHLY', 'DECLINING_BALANCE'];
    const q = executor
      .select()
      .from(assets)
      .where(and(isNull(assets.deletedAt), inArray(assets.status, ACTIVE_STATUSES as never[]), inArray(assets.depreciationMethod, methods as never[]), bookId ? eq(assets.bookId, bookId) : undefined, type === 'MONTHLY' ? sql`${assets.originalCost} > 0` : undefined))
      .orderBy(asc(assets.code));
    const rows: AssetRow[] = lock ? await q.for('update') : await q;
    if (type === 'YEARLY') return this.computeYear(executor, rows, period);
    const lines: PreviewLine[] = [];
    const skipped = { ...EMPTY_SKIPPED };
    const warnings: string[] = [];
    let gaps = 0;
    const end = periodEnd(period);
    for (const a of rows) {
      const startDate = a.depreciationStartDate ?? a.inUseDate ?? a.acquisitionDate;
      if (!startDate) {
        skipped.noStartDate++;
        continue;
      }
      if (startDate > end) {
        skipped.notStarted++;
        continue;
      }
      const last = a.lastDepreciationPeriod || coveredByOpening(a, type);
      if (last && last >= period) {
        skipped.done++;
        continue;
      }
      const state = { ...a, startDate, accumulated: a.accumulatedDepreciation, depreciationMethod: a.depreciationMethod };
      const amount = amountForPeriod(state, period);
      if (amount <= 0) {
        skipped.fullyDepreciated++;
        continue;
      }
      let warning: string | undefined;
      const startPeriod = startDate.slice(0, 7);
      if (last && last !== previousPeriod(period) && previousPeriod(period) >= startPeriod) {
        warning = `Kỳ gần nhất đã tính là ${last} — có thể bỏ sót kỳ giữa`;
        gaps++;
      } else if (!last && startPeriod < period) {
        warning = `Chưa tính kỳ nào từ khi bắt đầu (${startPeriod})`;
        gaps++;
      }
      lines.push({
        assetId: a.id,
        code: a.code,
        name: a.name,
        method: a.depreciationMethod,
        costBasis: a.originalCost,
        amount,
        accumulatedBefore: a.accumulatedDepreciation,
        accumulatedAfter: a.accumulatedDepreciation + amount,
        bookValueAfter: bookValueOf({ ...state, accumulated: a.accumulatedDepreciation + amount }),
        departmentId: a.departmentId,
        categoryId: a.categoryId,
        catchUp: 0,
        policyId: null,
        ruleName: '',
        rate: 0,
        warning,
      });
    }
    if (gaps) warnings.push(`${gaps} tài sản có dấu hiệu bỏ sót kỳ trước — nên chốt các kỳ trước theo thứ tự (hoặc nhập số dư đầu kỳ).`);
    return { period, periodType: type, lines, skipped, warnings, policies: [] as unknown[], total: lines.reduce((s, l) => s + l.amount, 0), catchUpTotal: 0 };
  }

  async preview(period: string, bookId?: number | null) {
    const r = await this.compute(this.db.db, period, false, bookId);
    const existing = await this.db.db.select().from(assetDepreciationRuns).where(and(eq(assetDepreciationRuns.period, period), eq(assetDepreciationRuns.status, 'DA_CHOT')));
    return { ...r, byDepartment: await this.summarize(r.lines), existingRuns: existing.map(({ policySnapshot: _p, ...x }) => x), methodLabels: METHOD_LABEL };
  }

  private async summarize(lines: { amount: number; departmentId: number | null }[]) {
    const depts = await this.db.db.select({ id: departments.id, name: departments.name }).from(departments);
    const dm = new Map(depts.map((d) => [d.id, d.name]));
    const agg = new Map<number, { departmentId: number; name: string; count: number; amount: number }>();
    for (const l of lines) {
      const k = l.departmentId ?? 0;
      const g = agg.get(k) ?? { departmentId: k, name: k ? (dm.get(k) ?? `#${k}`) : 'Kho / chưa giao', count: 0, amount: 0 };
      g.count++;
      g.amount += l.amount;
      agg.set(k, g);
    }
    return [...agg.values()].sort((a, b) => b.amount - a.amount);
  }

  /** Chốt kỳ. Kỳ đã chốt vẫn chốt BỔ SUNG được cho tài sản chưa tính (vd sổ Dược nhập sau). */
  async run(period: string, note: string, user: AccessContext, bookId?: number | null) {
    const runId = await this.db.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_depreciation'))`);
      const r = await this.compute(tx, period, true, bookId);
      if (!r.lines.length) throw new BadRequestException(`Không còn tài sản nào cần tính khấu hao/hao mòn trong kỳ ${period}`);
      const [run] = await tx
        .insert(assetDepreciationRuns)
        .values({ period, periodType: r.periodType, status: 'DA_CHOT', assetCount: r.lines.length, totalAmount: r.total, catchUpTotal: r.catchUpTotal, policySnapshot: r.policies, bookId: bookId || null, note: String(note ?? '').trim(), createdBy: user.id, createdByName: user.fullName })
        .returning({ id: assetDepreciationRuns.id });
      for (let i = 0; i < r.lines.length; i += 500) {
        const chunk = r.lines.slice(i, i + 500);
        await tx.insert(assetDepreciationLines).values(
          chunk.map((l) => ({ runId: run.id, assetId: l.assetId, method: l.method, costBasis: l.costBasis, amount: l.amount, accumulatedBefore: l.accumulatedBefore, accumulatedAfter: l.accumulatedAfter, bookValueAfter: l.bookValueAfter, departmentId: l.departmentId, categoryId: l.categoryId, catchUpAmount: l.catchUp, policyId: l.policyId, ruleName: l.ruleName, annualRate: l.rate })),
        );
      }
      // Cập nhật luỹ kế hàng loạt từ bảng dòng vừa ghi
      await tx.execute(sql`
        update ${assets} a set accumulated_depreciation = l.accumulated_after, last_depreciation_period = ${period}, row_version = a.row_version + 1, updated_at = now()
        from ${assetDepreciationLines} l where l.run_id = ${run.id} and l.asset_id = a.id`);
      await tx.execute(sql`
        insert into asset_events (asset_id, event_type, title, detail, user_id, user_name)
        select l.asset_id, 'DEPRECIATION', ${`Chốt ${r.periodType === 'YEARLY' ? 'hao mòn năm' : 'khấu hao tháng'} ${period}`},
               jsonb_build_object('runId', l.run_id, 'amount', l.amount, 'accumulatedAfter', l.accumulated_after, 'bookValueAfter', l.book_value_after),
               ${user.id}, ${user.fullName}
        from ${assetDepreciationLines} l where l.run_id = ${run.id}`);
      return run.id;
    });
    return this.runDetail(runId);
  }

  async cancel(runId: number, user: AccessContext) {
    await this.db.db.transaction(async (tx) => {
      const [run] = await tx.select().from(assetDepreciationRuns).where(eq(assetDepreciationRuns.id, runId)).for('update');
      if (!run) throw new NotFoundException('Không tìm thấy kỳ khấu hao');
      if (run.status !== 'DA_CHOT') throw new ConflictException('Kỳ này đã huỷ');
      if (run.createdBy === user.id && !user.isSuperAdmin) throw new ConflictException('Người chốt kỳ không được tự huỷ kỳ khấu hao');
      const [later] = await tx
        .select({ period: assetDepreciationRuns.period })
        .from(assetDepreciationRuns)
        .where(and(eq(assetDepreciationRuns.periodType, run.periodType), eq(assetDepreciationRuns.status, 'DA_CHOT'), sql`${assetDepreciationRuns.period} > ${run.period}`,
          // Chỉ vướng khi kỳ sau có cùng tài sản; sổ khác nhau huỷ độc lập được.
          sql`exists (select 1 from asset_depreciation_lines x join asset_depreciation_lines y on y.asset_id = x.asset_id and y.run_id = ${runId} where x.run_id = "asset_depreciation_runs"."id")`))
        .limit(1);
      if (later) throw new ConflictException(`Phải huỷ kỳ sau (${later.period}) trước khi huỷ kỳ ${run.period}`);
      // Trả luỹ kế + kỳ gần nhất về trước kỳ này
      await tx.execute(sql`
        update ${assets} a set accumulated_depreciation = greatest(0, a.accumulated_depreciation - l.amount - l.catch_up_amount),
          last_depreciation_period = coalesce((
            select r2.period from ${assetDepreciationLines} l2 join ${assetDepreciationRuns} r2 on r2.id = l2.run_id
            where l2.asset_id = a.id and r2.status = 'DA_CHOT' and r2.id <> ${runId} and r2.period_type = ${run.periodType}
            order by r2.period desc limit 1), ''),
          row_version = a.row_version + 1,
          updated_at = now()
        from ${assetDepreciationLines} l where l.run_id = ${runId} and l.asset_id = a.id`);
      await tx.update(assetDepreciationRuns).set({ status: 'DA_HUY', note: `${run.note}${run.note ? ' · ' : ''}Huỷ bởi ${user.fullName}` }).where(eq(assetDepreciationRuns.id, runId));
      await tx.execute(sql`
        insert into asset_events (asset_id, event_type, title, detail, user_id, user_name)
        select l.asset_id, 'DEPRECIATION_CANCEL', ${`Huỷ kỳ khấu hao ${run.period}`}, jsonb_build_object('runId', l.run_id, 'amount', l.amount), ${user.id}, ${user.fullName}
        from ${assetDepreciationLines} l where l.run_id = ${runId}`);
    });
    return this.runDetail(runId);
  }

  async runs() {
    const { policySnapshot: _p, ...cols } = getTableColumns(assetDepreciationRuns);
    return this.db.db.select({ ...cols, bookName: assetBooks.name }).from(assetDepreciationRuns).leftJoin(assetBooks, eq(assetBooks.id, assetDepreciationRuns.bookId)).orderBy(desc(assetDepreciationRuns.period), desc(assetDepreciationRuns.id)).limit(200);
  }

  async runDetail(runId: number) {
    const [run] = await this.db.db.select().from(assetDepreciationRuns).where(eq(assetDepreciationRuns.id, runId));
    if (!run) throw new NotFoundException('Không tìm thấy kỳ khấu hao');
    const lines = await this.db.db
      .select({
        id: assetDepreciationLines.id, assetId: assetDepreciationLines.assetId, code: assets.code, name: assets.name,
        method: assetDepreciationLines.method, costBasis: assetDepreciationLines.costBasis, amount: assetDepreciationLines.amount,
        accumulatedBefore: assetDepreciationLines.accumulatedBefore, accumulatedAfter: assetDepreciationLines.accumulatedAfter,
        bookValueAfter: assetDepreciationLines.bookValueAfter, departmentId: assetDepreciationLines.departmentId,
        catchUp: assetDepreciationLines.catchUpAmount, ruleName: assetDepreciationLines.ruleName, rate: assetDepreciationLines.annualRate,
        departmentName: departments.name, categoryName: assetCategories.name,
      })
      .from(assetDepreciationLines)
      .innerJoin(assets, eq(assets.id, assetDepreciationLines.assetId))
      .leftJoin(departments, eq(departments.id, assetDepreciationLines.departmentId))
      .leftJoin(assetCategories, eq(assetCategories.id, assetDepreciationLines.categoryId))
      .where(eq(assetDepreciationLines.runId, runId))
      .orderBy(asc(departments.name), asc(assets.code));
    return { ...run, lines, byDepartment: await this.summarize(lines) };
  }

  /** Sổ theo dõi khấu hao/hao mòn của một kỳ (Excel) */
  async exportRun(runId: number) {
    const run = await this.runDetail(runId);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Ky ${run.period}`);
    ws.addRow([`SỔ THEO DÕI ${run.periodType === 'YEARLY' ? 'HAO MÒN' : 'KHẤU HAO'} TÀI SẢN CỐ ĐỊNH — KỲ ${run.period}`]).font = { bold: true, size: 13 };
    ws.addRow([`Trạng thái: ${run.status === 'DA_CHOT' ? 'Đã chốt' : 'Đã huỷ'} · Người chốt: ${run.createdByName} · ${run.assetCount} tài sản`]);
    ws.addRow([]);
    const head = ws.addRow(['STT', 'Mã tài sản', 'Tên tài sản', 'Loại', 'Khoa/phòng', 'Nhóm theo quy định', 'Nguyên giá', 'Luỹ kế đầu kỳ', 'Hao mòn/khấu hao kỳ', 'Luỹ kế cuối kỳ', 'Giá trị còn lại']);
    head.font = { bold: true };
    head.eachCell((c) => {
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
      c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
      c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
    run.lines.forEach((l, i) => {
      ws.addRow([i + 1, l.code, l.name, l.categoryName ?? '', l.departmentName ?? 'Kho', l.ruleName ? `${l.ruleName} (${l.rate}%/năm)` : (METHOD_LABEL[l.method] ?? l.method), l.costBasis, l.accumulatedBefore, l.amount, l.accumulatedAfter, l.bookValueAfter]);
    });
    const sum = (k: 'costBasis' | 'accumulatedBefore' | 'amount' | 'accumulatedAfter' | 'bookValueAfter') => run.lines.reduce((s, l) => s + Number(l[k]), 0);
    const total = ws.addRow(['', '', 'TỔNG CỘNG', '', '', '', sum('costBasis'), sum('accumulatedBefore'), sum('amount'), sum('accumulatedAfter'), sum('bookValueAfter')]);
    total.font = { bold: true };
    ws.columns.forEach((c, i) => {
      c.width = [6, 18, 38, 22, 24, 24, 16, 16, 18, 16, 16][i] ?? 14;
      if (i >= 6) c.numFmt = '#,##0';
    });
    ws.views = [{ state: 'frozen', ySplit: 4 }];
    return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), fileName: `so-khau-hao-${run.period}.xlsx` };
  }

  /* ------------------------------------------------------------ Quy định hao mòn */
  /** Các quy định + mỗi loại tài sản đang rơi vào nhóm nào (để kế toán soát) */
  async policies() {
    const book = await PolicyBook.load(this.db.db);
    const usage = await this.db.db.select({ policyId: assetDepreciationLines.policyId, n: sql<number>`count(*)::int` })
      .from(assetDepreciationLines).innerJoin(assetDepreciationRuns, eq(assetDepreciationRuns.id, assetDepreciationLines.runId))
      .where(eq(assetDepreciationRuns.status, 'DA_CHOT')).groupBy(assetDepreciationLines.policyId);
    const usedBy = new Map(usage.map((u) => [u.policyId, u.n]));
    const cats = await this.db.db.select({ id: assetCategories.id, code: assetCategories.code, name: assetCategories.name, bookId: assetCategories.bookId, count: sql<number>`count(${assets.id})::int` })
      .from(assetCategories).leftJoin(assets, and(eq(assets.categoryId, assetCategories.id), isNull(assets.deletedAt)))
      .where(eq(assetCategories.active, true)).groupBy(assetCategories.id).orderBy(asc(assetCategories.path));
    return book.policies.map((p) => ({
      ...p, usedLines: usedBy.get(p.id) ?? 0,
      categories: p.useAssetRate ? [] : cats.map((c) => { const m = book.ruleFor(p, c.id); return { ...c, ruleId: m.rule?.id ?? null, source: m.source }; }),
    })).reverse();
  }

  async savePolicy(id: number | null, body: Record<string, unknown>) {
    const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
    const ints = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((x) => Number.isInteger(x) && x > 0))] : []);
    const head = {
      code: text(body.code, 40).toUpperCase(), name: text(body.name, 200), legalBasis: text(body.legalBasis, 500), note: text(body.note, 1000),
      effectiveYear: Math.trunc(Number(body.effectiveYear)), thresholdCost: Number(body.thresholdCost), bookIds: ints(body.bookIds),
      firstYearRule: body.firstYearRule === 'MONTHLY' ? 'MONTHLY' : 'FULL', useAssetRate: body.useAssetRate === true, spreadRemaining: body.spreadRemaining !== false, active: body.active !== false,
    };
    if (!head.code || !head.name) throw new BadRequestException('Hãy nhập mã và tên quy định');
    if (!(head.effectiveYear >= 1900 && head.effectiveYear <= 2200)) throw new BadRequestException('Năm bắt đầu áp dụng không hợp lệ');
    if (!(head.thresholdCost >= 0)) throw new BadRequestException('Ngưỡng nguyên giá không hợp lệ');
    const rules = (Array.isArray(body.rules) ? (body.rules as Record<string, unknown>[]) : []).slice(0, 200).map((r, i) => ({
      name: text(r.name, 200), lifeYears: Number(r.lifeYears) || 0, annualRate: Number(r.annualRate) || 0,
      keywords: Array.isArray(r.keywords) ? r.keywords.map((k) => text(k, 80)).filter(Boolean).slice(0, 50) : [], categoryIds: ints(r.categoryIds),
      noThreshold: r.noThreshold === true, useAssetLife: r.useAssetLife === true, isDefault: r.isDefault === true, sortOrder: (i + 1) * 10,
    }));
    if (!head.useAssetRate) {
      if (!rules.length) throw new BadRequestException('Quy định cần ít nhất một nhóm tài sản');
      if (rules.filter((r) => r.isDefault).length !== 1) throw new BadRequestException('Chọn đúng một nhóm mặc định cho loại tài sản chưa gán');
      for (const r of rules) {
        if (!r.name) throw new BadRequestException('Có nhóm chưa nhập tên');
        if (!r.useAssetLife && !(r.lifeYears >= 1 && r.lifeYears <= 200)) throw new BadRequestException(`Nhóm "${r.name}": số năm sử dụng phải từ 1 đến 200`);
        if (r.annualRate < 0 || r.annualRate > 100) throw new BadRequestException(`Nhóm "${r.name}": tỉ lệ phải từ 0 đến 100%`);
        // Tỉ lệ và số năm phải khớp nhau (cho phép sai số làm tròn), tránh gõ nhầm làm sai cả sổ.
        if (!r.useAssetLife && r.annualRate > 0 && Math.abs(r.annualRate * r.lifeYears - 100) > 2) throw new BadRequestException(`Nhóm "${r.name}": ${r.lifeYears} năm tương ứng ${(100 / r.lifeYears).toFixed(2)}%/năm, không phải ${r.annualRate}%`);
      }
      const seen = new Set<number>();
      for (const c of rules.flatMap((r) => r.categoryIds)) { if (seen.has(c)) throw new BadRequestException('Một loại tài sản đang được gán vào hai nhóm'); seen.add(c); }
    }
    await this.db.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_depreciation'))`);
      const [dup] = await tx.select({ id: assetDepreciationPolicies.id }).from(assetDepreciationPolicies)
        .where(and(sql`lower(${assetDepreciationPolicies.code}) = lower(${head.code})`, id ? sql`${assetDepreciationPolicies.id} <> ${id}` : undefined));
      if (dup) throw new ConflictException(`Mã quy định "${head.code}" đã có`);
      let policyId = id;
      if (id) {
        await this.assertPolicyUnused(tx, id);
        const [row] = await tx.update(assetDepreciationPolicies).set({ ...head, updatedAt: new Date() }).where(eq(assetDepreciationPolicies.id, id)).returning({ id: assetDepreciationPolicies.id });
        if (!row) throw new NotFoundException('Không tìm thấy quy định');
        await tx.delete(assetDepreciationRules).where(eq(assetDepreciationRules.policyId, id));
      } else {
        const [row] = await tx.insert(assetDepreciationPolicies).values(head).returning({ id: assetDepreciationPolicies.id });
        policyId = row!.id;
      }
      if (rules.length) await tx.insert(assetDepreciationRules).values(rules.map((r) => ({ ...r, policyId: policyId! })));
    });
    return this.policies();
  }

  async removePolicy(id: number) {
    await this.db.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('asset_depreciation'))`);
      await this.assertPolicyUnused(tx, id);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(assetDepreciationPolicies);
      if (n <= 1) throw new ConflictException('Phải còn ít nhất một quy định hao mòn');
      const gone = await tx.delete(assetDepreciationPolicies).where(eq(assetDepreciationPolicies.id, id)).returning({ id: assetDepreciationPolicies.id });
      if (!gone.length) throw new NotFoundException('Không tìm thấy quy định');
    });
    return this.policies();
  }

  /** Quy định đã dùng để chốt sổ thì khoá lại: thông tư thay đổi = tạo quy định mới có năm áp dụng mới */
  private async assertPolicyUnused(tx: Executor, id: number) {
    const [used] = await tx.select({ period: assetDepreciationRuns.period }).from(assetDepreciationLines)
      .innerJoin(assetDepreciationRuns, eq(assetDepreciationRuns.id, assetDepreciationLines.runId))
      .where(and(eq(assetDepreciationLines.policyId, id), eq(assetDepreciationRuns.status, 'DA_CHOT'))).limit(1);
    if (used) throw new ConflictException(`Quy định này đã dùng để chốt kỳ ${used.period} nên không sửa được. Hãy bấm "Tạo bản mới" và đặt năm bắt đầu áp dụng, hoặc huỷ kỳ đã chốt trước.`);
  }

  /** Gợi ý kỳ kế tiếp cần chốt */
  async suggest() {
    const today = todayISO();
    const last = await this.db.db
      .select({ periodType: assetDepreciationRuns.periodType, period: sql<string>`max(${assetDepreciationRuns.period})` })
      .from(assetDepreciationRuns)
      .where(eq(assetDepreciationRuns.status, 'DA_CHOT'))
      .groupBy(assetDepreciationRuns.periodType);
    const m = Object.fromEntries(last.map((l) => [l.periodType, l.period]));
    const [counts] = await this.db.db
      .select({
        yearly: sql<number>`count(*) filter (where ${assets.depreciationMethod} = 'STRAIGHT_LINE_YEARLY')::int`,
        monthly: sql<number>`count(*) filter (where ${assets.depreciationMethod} in ('STRAIGHT_LINE_MONTHLY','DECLINING_BALANCE'))::int`,
      })
      .from(assets)
      .where(and(isNull(assets.deletedAt), inArray(assets.status, ACTIVE_STATUSES as never[])));
    return {
      lastYearly: m.YEARLY ?? null,
      lastMonthly: m.MONTHLY ?? null,
      yearlyAssets: counts?.yearly ?? 0,
      monthlyAssets: counts?.monthly ?? 0,
      suggestedYear: m.YEARLY ? String(Math.min(Number(m.YEARLY) + 1, Number(today.slice(0, 4)))) : String(Number(today.slice(0, 4)) - (today.slice(5, 7) === '12' ? 0 : 1)),
      suggestedMonth: m.MONTHLY ? (m.MONTHLY >= today.slice(0, 7) ? today.slice(0, 7) : nextMonth(m.MONTHLY)) : today.slice(0, 7),
    };
  }
}

function nextMonth(p: string) {
  const [y, m] = p.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
