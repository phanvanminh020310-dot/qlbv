/**
 * Hao mòn theo NĂM dựa trên quy định có hiệu lực từng thời kỳ (bảng asset_depreciation_policies/rules).
 *
 * Mỗi năm lấy quy định có năm hiệu lực gần nhất ≤ năm đó (quy định riêng của sổ ưu tiên hơn quy định chung).
 * Phần tính toán là hàm thuần để kiểm thử được bằng số.
 *
 *  - Mức năm = nguyên giá × tỉ lệ; năm cuối = nguyên giá − luỹ kế (không âm, không vượt nguyên giá).
 *  - Quy định mới đổi thời gian sử dụng của tài sản đang dùng: phần còn lại chia đều cho số năm còn lại;
 *    đã quá thời gian mới thì tính hết trong năm đầu áp dụng (TT 141/2025 Điều 18).
 *  - Dưới ngưỡng ghi nhận (10 triệu đồng) thì không phải TSCĐ, không tính hao mòn.
 *  - Làm tròn số nguyên đồng.
 */
import { asc } from 'drizzle-orm';
import type { Executor } from '../../db/db.service';
import { assetCategories, assetDepreciationPolicies, assetDepreciationRules } from '../../db/schema';
import { normalizeVN } from '../hsba/hsba.service';

export type PolicyRow = typeof assetDepreciationPolicies.$inferSelect;
export type RuleRow = typeof assetDepreciationRules.$inferSelect;
export type PolicyWithRules = PolicyRow & { rules: RuleRow[] };
export interface CategoryNode { id: number; name: string; parentId: number | null; code?: string; bookId?: number | null }

export interface WearAsset {
  originalCost: number;
  kind: string;
  bookId: number | null;
  categoryId: number | null;
  usefulLifeMonths: number;
  annualRate: number;
  startDate: string;
  accumulated: number;
  /** Năm cuối đã nằm trong luỹ kế ('' = chưa tính năm nào) */
  doneYear: string;
}

export type MatchSource = 'ASSET' | 'CATEGORY' | 'KEYWORD' | 'DEFAULT';
export interface WearTerms {
  policy: PolicyWithRules | null;
  ruleName: string;
  lifeYears: number;
  rate: number;
  source: MatchSource;
  noThreshold: boolean;
}

const words = (s: string) => ` ${normalizeVN(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;

export class PolicyBook {
  private readonly cats: Map<number, CategoryNode>;
  private readonly memo = new Map<string, { rule: RuleRow | null; source: MatchSource }>();
  private readonly keywords = new Map<number, string[]>();

  constructor(readonly policies: PolicyWithRules[], categories: CategoryNode[]) {
    this.cats = new Map(categories.map((c) => [c.id, c]));
  }

  static async load(executor: Executor): Promise<PolicyBook> {
    const policies = await executor.select().from(assetDepreciationPolicies).orderBy(asc(assetDepreciationPolicies.effectiveYear), asc(assetDepreciationPolicies.id));
    const rules = await executor.select().from(assetDepreciationRules).orderBy(asc(assetDepreciationRules.sortOrder), asc(assetDepreciationRules.id));
    const cats = await executor.select({ id: assetCategories.id, name: assetCategories.name, parentId: assetCategories.parentId, code: assetCategories.code, bookId: assetCategories.bookId }).from(assetCategories);
    return new PolicyBook(policies.map((p) => ({ ...p, rules: rules.filter((r) => r.policyId === p.id) })), cats);
  }

  policyFor(year: number, bookId: number | null): PolicyWithRules | null {
    let best: PolicyWithRules | null = null;
    for (const p of this.policies) {
      if (!p.active || p.effectiveYear > year) continue;
      const own = p.bookIds.length > 0;
      if (own && (bookId == null || !p.bookIds.includes(bookId))) continue;
      const bestOwn = !!best && best.bookIds.length > 0;
      if (!best || (own && !bestOwn) || (own === bestOwn && p.effectiveYear >= best.effectiveYear)) best = p;
    }
    return best;
  }

  /** Loại tài sản → nhóm trong quy định: gán tay (kể cả ở loại cha) → từ khoá trong tên loại → nhóm mặc định */
  ruleFor(policy: PolicyWithRules, categoryId: number | null): { rule: RuleRow | null; source: MatchSource } {
    const key = `${policy.id}:${categoryId ?? 0}`;
    const hit = this.memo.get(key);
    if (hit) return hit;
    const chain: CategoryNode[] = [];
    for (let c = categoryId ? this.cats.get(categoryId) : undefined; c && chain.length < 20; c = c.parentId ? this.cats.get(c.parentId) : undefined) chain.push(c);
    let found: { rule: RuleRow | null; source: MatchSource } | null = null;
    for (const c of chain) {
      const rule = policy.rules.find((r) => r.categoryIds.includes(c.id));
      if (rule) { found = { rule, source: 'CATEGORY' }; break; }
    }
    for (const c of found ? [] : chain) {
      const name = words(c.name);
      let bestLen = 0;
      for (const rule of policy.rules) {
        let kws = this.keywords.get(rule.id);
        if (!kws) this.keywords.set(rule.id, (kws = rule.keywords.map(words).filter((k) => k.trim())));
        for (const k of kws) if (k.length > bestLen && name.includes(k)) { bestLen = k.length; found = { rule, source: 'KEYWORD' }; }
      }
      if (found) break;
    }
    const result = found ?? { rule: policy.rules.find((r) => r.isDefault) ?? null, source: 'DEFAULT' as const };
    this.memo.set(key, result);
    return result;
  }

  terms(a: Pick<WearAsset, 'bookId' | 'categoryId' | 'kind' | 'usefulLifeMonths' | 'annualRate'>, year: number): WearTerms {
    const own = { lifeYears: Math.max(1, (a.usefulLifeMonths || 12) / 12), rate: a.annualRate > 0 ? a.annualRate : 1200 / Math.max(12, a.usefulLifeMonths || 12) };
    const policy = this.policyFor(year, a.bookId);
    if (!policy || policy.useAssetRate) return { policy, ruleName: 'Theo hồ sơ tài sản', ...own, source: 'ASSET', noThreshold: false };
    const { rule, source } = this.ruleFor(policy, a.categoryId);
    // Tài sản vô hình không có trong phụ lục chung: theo thời gian ghi trên hồ sơ, trừ khi đã gán nhóm.
    if (!rule || rule.useAssetLife || (a.kind === 'TSCD_VO_HINH' && source === 'DEFAULT')) {
      return { policy, ruleName: rule?.useAssetLife ? rule.name : 'Theo hồ sơ tài sản', ...own, source: rule?.useAssetLife ? source : 'ASSET', noThreshold: rule?.noThreshold ?? false };
    }
    const lifeYears = rule.lifeYears > 0 ? rule.lifeYears : 100 / Math.max(0.01, rule.annualRate);
    return { policy, ruleName: rule.name, lifeYears, rate: rule.annualRate > 0 ? rule.annualRate : 100 / lifeYears, source, noThreshold: rule.noThreshold };
  }

  belowThreshold(a: WearAsset, year: number): boolean {
    const t = this.terms(a, year);
    return !t.noThreshold && a.originalCost < (t.policy?.thresholdCost ?? 0);
  }

  /** Hao mòn từng năm từ sau năm đã tính đến hết `toYear` */
  wear(a: WearAsset, toYear: number): WearYear[] {
    const out: WearYear[] = [];
    const startYear = Number(a.startDate.slice(0, 4));
    const startMonth = Number(a.startDate.slice(5, 7));
    const from = a.doneYear ? Math.max(startYear, Number(a.doneYear) + 1) : startYear;
    let accumulated = a.accumulated;
    for (let year = from; year <= toYear; year++) {
      const remaining = a.originalCost - accumulated;
      if (remaining <= 0) break;
      const t = this.terms(a, year);
      if (!t.noThreshold && a.originalCost < (t.policy?.thresholdCost ?? 0)) continue;
      const partial = t.policy?.firstYearRule === 'MONTHLY' && startMonth > 1;
      const yearsLeft = t.lifeYears + (partial ? 1 : 0) - (year - startYear);
      const eff = t.policy?.effectiveYear ?? 0;
      const changed = !!t.policy?.spreadRemaining && startYear < eff && Math.abs(this.terms(a, eff - 1).lifeYears - t.lifeYears) > 0.01;
      let amount: number;
      if (yearsLeft <= 1) amount = remaining;
      else if (changed) amount = remaining / yearsLeft;
      else amount = (a.originalCost * t.rate) / 100 * (partial && year === startYear ? (13 - startMonth) / 12 : 1);
      amount = Math.min(remaining, Math.round(amount));
      if (amount <= 0) continue;
      accumulated += amount;
      out.push({ year, amount, accumulated, bookValue: a.originalCost - accumulated, terms: t });
    }
    return out;
  }
}

export interface WearYear { year: number; amount: number; accumulated: number; bookValue: number; terms: WearTerms }

export function doneYearOf(a: { lastDepreciationPeriod: string; openingDate: string | null; openingAccumulated: number }): string {
  if (a.lastDepreciationPeriod) return a.lastDepreciationPeriod.slice(0, 4);
  if (!a.openingDate || !(a.openingAccumulated > 0)) return '';
  const y = a.openingDate.slice(0, 4);
  return a.openingDate.slice(5) === '12-31' ? y : String(Number(y) - 1);
}

export function toWearAsset(a: {
  originalCost: number; kind: string; bookId: number | null; categoryId: number | null; usefulLifeMonths: number; annualRate: number;
  accumulatedDepreciation: number; lastDepreciationPeriod: string; openingDate: string | null; openingAccumulated: number;
}, startDate: string): WearAsset {
  return {
    originalCost: Number(a.originalCost), kind: a.kind, bookId: a.bookId, categoryId: a.categoryId, usefulLifeMonths: a.usefulLifeMonths,
    annualRate: Number(a.annualRate), startDate, accumulated: Number(a.accumulatedDepreciation), doneYear: doneYearOf(a),
  };
}
