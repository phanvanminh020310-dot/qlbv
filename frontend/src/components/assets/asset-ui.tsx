'use client';

import { useQuery } from '@tanstack/react-query';
import { BarChart3, BookCopy, Boxes, Building2, CalendarClock, ClipboardCheck, ClipboardList, LayoutDashboard, Printer, ScanLine, Search, Settings2, TrendingDown, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { apiFetch } from '@/lib/api';
import { ASSET_STATUS, daysUntil, money, saveBook, TX_STATUS, useAssetBooks, type AssetRow } from '@/lib/assets';
import { useAuth } from '@/lib/auth';
import { cn, formatDate } from '@/lib/utils';

/* ------------------------------------------------------------ Nhãn trạng thái */
export function Pill({ color, children, className }: { color: string; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', className)}
      style={{ color, backgroundColor: `${color}1a`, boxShadow: `inset 0 0 0 1px ${color}33` }}
    >
      <span className="size-1.5 rounded-full" style={{ backgroundColor: color }} />
      {children}
    </span>
  );
}

export const AssetStatus = ({ status }: { status: string }) => {
  const s = ASSET_STATUS[status] ?? { label: status, color: '#626d7d' };
  return <Pill color={s.color}>{s.label}</Pill>;
};

export const TxStatus = ({ status }: { status: string }) => {
  const s = TX_STATUS[status] ?? { label: status, color: '#626d7d' };
  return <Pill color={s.color}>{s.label}</Pill>;
};

/** Hạn (kiểm định/bảo dưỡng/bảo hành): đỏ quá hạn · cam ≤ 30 ngày · xám còn xa */
export function DueBadge({ date, empty = '—' }: { date?: string | null; empty?: string }) {
  const d = daysUntil(date);
  if (d === null) return <span className="text-[var(--muted-foreground)]">{empty}</span>;
  const color = d < 0 ? '#d63939' : d <= 30 ? '#f59f00' : '#626d7d';
  return (
    <span className="inline-flex flex-col leading-tight">
      <span>{formatDate(date)}</span>
      <span className="text-[10px] font-semibold" style={{ color }}>
        {d < 0 ? `quá ${-d} ngày` : d === 0 ? 'hôm nay' : `còn ${d} ngày`}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------ Thẻ số liệu */
export function Kpi({
  label,
  value,
  hint,
  icon,
  color = '#1abb9c',
  href,
  progress,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: ReactNode;
  color?: string;
  href?: string;
  progress?: number;
}) {
  const body = (
    <div className="relative h-full overflow-hidden rounded-lg border bg-[var(--card)] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[11.5px] font-medium uppercase tracking-[0.3px] text-[var(--text-muted)]">{label}</div>
        <div className="grid size-10 shrink-0 place-items-center rounded-md [&_svg]:size-5" style={{ backgroundColor: `${color}14`, color }}>
          {icon}
        </div>
      </div>
      <div className="mt-1 text-[22px] font-semibold leading-[1.2] tracking-[-0.5px] tabular-nums">{value}</div>
      {progress !== undefined ? (
        <div className="mt-2 h-[5px] overflow-hidden rounded-[3px] bg-[var(--muted)]">
          <div className="h-full rounded-[3px] transition-all duration-200" style={{ width: `${Math.min(100, Math.max(0, progress))}%`, backgroundColor: color }} />
        </div>
      ) : null}
      {hint ? <div className="mt-1 text-[11px] font-semibold text-[var(--text-muted)]">{hint}</div> : null}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

/* ------------------------------------------------------------ Điều hướng phân hệ */
const SUBNAV = [
  { href: '/tai-san', label: 'Tổng quan', icon: LayoutDashboard, perm: ['asset.dashboard', 'asset.view'] },
  { href: '/tai-san/danh-sach', label: 'Danh sách', icon: Boxes, perm: ['asset.view'] },
  { href: '/tai-san/nghiep-vu', label: 'Chứng từ', icon: ClipboardCheck, perm: ['asset.transaction.view'] },
  { href: '/tai-san/kiem-ke', label: 'Kiểm kê', icon: ClipboardList, perm: ['asset.inventory.view', 'asset.inventory.scan', 'asset.inventory.manage'] },
  { href: '/tai-san/khau-hao', label: 'Khấu hao', icon: TrendingDown, perm: ['asset.depreciation.view'] },
  { href: '/tai-san/bao-tri', label: 'Lịch bảo trì', icon: CalendarClock, perm: ['asset.view'] },
  { href: '/tai-san/bao-cao', label: 'Báo cáo', icon: BarChart3, perm: ['asset.report.view'] },
  { href: '/tai-san/in-tem', label: 'In tem', icon: Printer, perm: ['asset.label.print'] },
  { href: '/tai-san/tra-cuu', label: 'Quét mã', icon: ScanLine, perm: ['asset.view'] },
  { href: '/tai-san/danh-muc', label: 'Danh mục', icon: Settings2, perm: ['asset.catalog.view'] },
  { href: '/tai-san/so-quan-ly', label: 'Sổ quản lý', icon: BookCopy, perm: ['asset.catalog.view'] },
  { href: '/tai-san/doanh-nghiep', label: 'Doanh nghiệp', icon: Building2, perm: ['asset.view'] },
];

/* ------------------------------------------------------------ Chọn sổ quản lý */
/** Thanh chọn sổ (Tất cả · CNTT · Dược – TBYT · Chung…) — lưu lựa chọn để các trang tài sản dùng chung */
export function BookTabs({ value, onChange, className }: { value: number; onChange: (id: number) => void; className?: string }) {
  const books = useAssetBooks(true).data ?? [];
  if (books.length < 2) return null;
  const pick = (id: number) => {
    saveBook(id);
    onChange(id);
  };
  return (
    <div className={cn('thin-scroll flex gap-0.5 overflow-x-auto rounded-md bg-[var(--muted)] p-[3px]', className)} role="tablist" aria-label="Sổ quản lý">
      {[{ id: 0, shortName: 'Tất cả sổ', name: 'Tất cả sổ quản lý', assetCount: books.reduce((a, b) => a + (b.assetCount ?? 0), 0) }, ...books].map((b) => (
        <button
          key={b.id}
          type="button"
          role="tab"
          aria-selected={value === b.id}
          title={b.name}
          onClick={() => pick(b.id)}
          className={cn(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded px-3.5 py-1.5 text-[12.5px] font-medium transition-colors',
            value === b.id ? 'bg-[var(--card)] text-[var(--foreground)] shadow-[0_1px_2px_rgb(15_23_42/0.06)]' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
          )}
        >
          <BookCopy className="size-3.5" />
          {b.shortName || b.name}
          <span className={cn('rounded-[10px] px-1.5 text-[10px] font-semibold leading-[1.6] tabular-nums', value === b.id ? 'bg-[var(--primary-lt)] text-[var(--accent-foreground)]' : 'bg-[var(--card)] text-[var(--text-muted)]')}>{(b.assetCount ?? 0).toLocaleString('vi-VN')}</span>
        </button>
      ))}
    </div>
  );
}

export function AssetSubnav() {
  const pathname = usePathname();
  const can = useAuth((s) => s.can);
  const items = SUBNAV.filter((i) => i.perm.some((p) => can(p)));
  const active = (href: string) => (href === '/tai-san' ? pathname === '/tai-san' : pathname.startsWith(href));
  return (
    <div className="thin-scroll mb-4 flex gap-0.5 overflow-x-auto rounded-md bg-[var(--muted)] p-[3px]">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          className={cn(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded px-3.5 py-1.5 text-[12.5px] font-medium transition-colors',
            active(i.href)
              ? 'bg-[var(--card)] text-[var(--foreground)] shadow-[0_1px_2px_rgb(15_23_42/0.06)]'
              : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]',
          )}
        >
          <i.icon className="size-3.5" />
          {i.label}
        </Link>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ Chọn tài sản */
/**
 * Hộp chọn tài sản cho chứng từ: tìm theo mã/tên/serial, lọc theo trạng thái hợp lệ,
 * hoặc quét mã vạch liên tục (máy quét dạng bàn phím: gõ mã + Enter).
 */
export function AssetPicker({
  open,
  onClose,
  onPick,
  allowedStatuses,
  exclude = [],
  title = 'Chọn tài sản',
  bookId,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (rows: AssetRow[]) => void;
  allowedStatuses?: string[];
  exclude?: number[];
  title?: string;
  /** Giới hạn trong một sổ quản lý (chứng từ chỉ thuộc một sổ) */
  bookId?: number | null;
}) {
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [picked, setPicked] = useState<Map<number, AssetRow>>(new Map());
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    if (open) {
      setPicked(new Map());
      setScanMsg(null);
    }
  }, [open]);
  const status = allowedStatuses?.join(',') ?? 'ACTIVE';
  const { data, isFetching } = useQuery({
    queryKey: ['asset-picker', debounced, status, bookId ?? null],
    queryFn: () => apiFetch<{ items: AssetRow[]; total: number }>(`/assets?pageSize=50&sortBy=code&sortDir=asc&status=${status}&q=${encodeURIComponent(debounced)}${bookId ? `&bookId=${bookId}` : ''}`),
    enabled: open,
  });
  const ex = useMemo(() => new Set(exclude), [exclude]);
  const rows = (data?.items ?? []).filter((r) => !ex.has(r.id));
  const toggle = (r: AssetRow) =>
    setPicked((m) => {
      const n = new Map(m);
      if (n.has(r.id)) n.delete(r.id);
      else n.set(r.id, r);
      return n;
    });
  const onScan = async () => {
    const code = scan.trim();
    if (!code) return;
    setScan('');
    try {
      const a = await apiFetch<AssetRow>(`/assets/lookup/${encodeURIComponent(code)}`);
      if (ex.has(a.id) || picked.has(a.id)) return setScanMsg({ ok: false, text: `${a.code} đã có trong danh sách` });
      if (bookId && a.bookId && a.bookId !== bookId) return setScanMsg({ ok: false, text: `${a.code} thuộc sổ ${a.bookName ?? 'khác'} — chứng từ chỉ gồm tài sản của một sổ` });
      if (allowedStatuses && !allowedStatuses.includes(a.status)) {
        return setScanMsg({ ok: false, text: `${a.code} đang "${ASSET_STATUS[a.status]?.label}" — không hợp lệ cho chứng từ này` });
      }
      setPicked((m) => new Map(m).set(a.id, a));
      setScanMsg({ ok: true, text: `✓ ${a.code} — ${a.name}` });
    } catch (e) {
      setScanMsg({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="xl"
      description={allowedStatuses ? `Chỉ hiện tài sản đang: ${allowedStatuses.map((s) => ASSET_STATUS[s]?.label ?? s).join(', ')}` : undefined}
      footer={
        <>
          <span className="mr-auto text-sm text-[var(--muted-foreground)]">Đã chọn {picked.size} tài sản</span>
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
          <Button disabled={!picked.size} onClick={() => (onPick([...picked.values()]), onClose())}>
            Thêm {picked.size || ''} tài sản
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-[var(--muted-foreground)]" />
            <Input autoFocus className="pl-8" placeholder="Tìm mã, tên, serial…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="relative">
            <ScanLine className="absolute left-2.5 top-2.5 size-4 text-[var(--accent-foreground)]" />
            <Input
              className="pl-8"
              placeholder="Quét mã vạch / QR rồi Enter…"
              value={scan}
              onChange={(e) => setScan(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), onScan())}
            />
          </div>
        </div>
        {scanMsg ? <div className={cn('rounded-lg px-3 py-1.5 text-xs', scanMsg.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700')}>{scanMsg.text}</div> : null}
        {picked.size ? (
          <div className="flex flex-wrap gap-1.5">
            {[...picked.values()].map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-xs text-[var(--accent-foreground)] ring-1 ring-[var(--primary)]">
                <span className="font-mono">{r.code}</span>
                <button type="button" onClick={() => toggle(r)} aria-label="Bỏ chọn">
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="thin-scroll max-h-[50vh] overflow-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-[var(--muted)] text-left text-xs">
              <tr>
                <th className="w-8 p-2" />
                <th className="p-2">Mã</th>
                <th className="p-2">Tên tài sản</th>
                <th className="p-2">Khoa/phòng</th>
                <th className="p-2">Trạng thái</th>
                <th className="p-2 text-right">Nguyên giá</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => toggle(r)} className={cn('cursor-pointer border-t hover:bg-[var(--muted)]', picked.has(r.id) && 'bg-[var(--accent)]/70')}>
                  <td className="p-2">
                    <input type="checkbox" readOnly checked={picked.has(r.id)} className="accent-[var(--primary)]" />
                  </td>
                  <td className="p-2 font-mono text-xs">{r.code}</td>
                  <td className="p-2">
                    <div className="font-medium">{r.name}</div>
                    <div className="text-[11px] text-[var(--muted-foreground)]">{[r.model, r.serialNumber && `S/N ${r.serialNumber}`].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="p-2 text-xs">{r.departmentName ?? 'Kho'}</td>
                  <td className="p-2">
                    <AssetStatus status={r.status} />
                  </td>
                  <td className="p-2 text-right tabular-nums">{money(r.originalCost)}</td>
                </tr>
              ))}
              {!rows.length ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-sm text-[var(--muted-foreground)]">
                    {isFetching ? 'Đang tải…' : 'Không có tài sản phù hợp'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </Dialog>
  );
}

/** Ô thông tin nhãn–giá trị trong trang chi tiết */
export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">{label}</div>
      <div className="mt-0.5 break-words text-sm">{children || <span className="text-[var(--muted-foreground)]">—</span>}</div>
    </div>
  );
}
