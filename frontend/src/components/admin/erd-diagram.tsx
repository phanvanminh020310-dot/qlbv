'use client';

/**
 * SƠ ĐỒ QUAN HỆ CSDL (ERD) — vẽ toàn bộ bảng và đường liên kết khoá ngoại trên một mặt phẳng:
 *   - lăn chuột để phóng to/thu nhỏ quanh con trỏ, kéo nền để di chuyển, kéo thẻ bảng để sắp xếp;
 *   - bấm một bảng: tô sáng bảng đó, các bảng liên kết và đường nối, làm mờ phần còn lại;
 *   - “Vừa màn hình”, bản đồ thu nhỏ (minimap), tìm bảng, chỉ hiện bảng liên quan, toàn màn hình;
 *   - bảng tô màu theo phân hệ (suy ra từ tiền tố tên bảng), vị trí kéo thả được ghi nhớ trên máy.
 * Chỉ đọc metadata (PK/FK) — không thay đổi CSDL.
 */
import { ArrowDownLeft, ArrowUpRight, Crosshair, Focus, GitBranch, KeyRound, Maximize2, Minimize2, Minus, Plus, RotateCcw, Rows3, Rows4, Search, X } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import type { SqlSchemaTable } from '@/lib/sql-schema';

/* ------------------------------------------------------------------ Phân hệ & màu */

export interface ErdDomain {
  key: string;
  label: string;
  color: string;
  test: (name: string) => boolean;
}

export const ERD_DOMAINS: ErdDomain[] = [
  { key: 'org', label: 'Tổ chức & người dùng', color: '#17a2b8', test: (n) => /^(users?|user_|roles?|role_|permissions?|departments?|department_|job_titles|management_positions|signatures?|sessions?|refresh_tokens|user_biometrics)/.test(n) },
  { key: 'task', label: 'Công việc', color: '#ae3ec9', test: (n) => /^(tasks?|task_|projects?|project_)/.test(n) },
  { key: 'hsba', label: 'Hồ sơ bệnh án', color: '#d6336c', test: (n) => n.startsWith('hsba') },
  { key: 'attendance', label: 'Chấm công', color: '#f76707', test: (n) => n.includes('attendance') },
  { key: 'duty', label: 'Lịch khám / lịch học', color: '#066fd1', test: (n) => /^(duty|staff_learning|national_holiday|holiday)/.test(n) },
  { key: 'asset', label: 'Tài sản', color: '#1abb9c', test: (n) => n.startsWith('asset') },
  { key: 'report', label: 'Báo cáo', color: '#2fb344', test: (n) => /^(report|studio|dashboard)/.test(n) },
  { key: 'print', label: 'In ấn', color: '#f59f00', test: (n) => n.startsWith('print') || n.startsWith('font') },
  { key: 'system', label: 'Hệ thống khác', color: '#626d7d', test: () => true },
];

export function domainOf(name: string): ErdDomain {
  return ERD_DOMAINS.find((d) => d.test(name)) ?? ERD_DOMAINS[ERD_DOMAINS.length - 1]!;
}

/* ------------------------------------------------------------------ Kích thước & bố cục */

const NODE_W = 260;
const HEAD_H = 40;
const ROW_H = 18;
const PAD_B = 8;
const MAX_ROWS_COMPACT = 14;
const LAYOUT_KEY = 'qlbs.erd.layout.v1';

interface Rel {
  id: string;
  name: string;
  from: string;
  fromCol: string;
  to: string;
  toCol: string;
  onUpdate: string;
  onDelete: string;
}

interface NodeGeo {
  rows: Array<{ name: string; type: string; pk: boolean; fk: boolean; comment?: string }>;
  hidden: number;
  h: number;
}

type Pos = Record<string, { x: number; y: number }>;

/** Hàng hiển thị trong thẻ bảng: gọn = khoá chính + khoá ngoại (tối đa 14), đầy đủ = mọi cột */
function nodeGeo(t: SqlSchemaTable, full: boolean): NodeGeo {
  const fks = new Set((t.foreignKeys ?? []).map((f) => f.column));
  const all = t.columns.map((c) => ({ name: c.name, type: c.type, pk: c.primaryKey, fk: fks.has(c.name), comment: (c as { comment?: string }).comment }));
  const rows = full ? all : all.filter((c) => c.pk || c.fk).slice(0, MAX_ROWS_COMPACT);
  const hidden = all.length - rows.length;
  return { rows, hidden, h: HEAD_H + rows.length * ROW_H + (hidden > 0 ? ROW_H : 0) + PAD_B };
}

/** Bố cục mặc định: gom theo phân hệ, mỗi phân hệ là một khối nhiều cột; các khối xếp theo hàng */
function autoLayout(tables: SqlSchemaTable[], geo: Map<string, NodeGeo>, rels: Rel[]): Pos {
  const pos: Pos = {};
  const degree = new Map<string, number>();
  for (const r of rels) {
    degree.set(r.from, (degree.get(r.from) ?? 0) + 1);
    degree.set(r.to, (degree.get(r.to) ?? 0) + 1);
  }
  const GAP_X = 70;
  const GAP_Y = 40;
  const CLUSTER_GAP = 140;
  const MAX_W = 5200;
  let cx = 0;
  let cy = 0;
  let rowH = 0;
  for (const d of ERD_DOMAINS) {
    // bảng được tham chiếu nhiều đứng trước (gần giữa khối)
    const list = tables.filter((t) => domainOf(t.name).key === d.key).sort((a, b) => (degree.get(b.name) ?? 0) - (degree.get(a.name) ?? 0) || a.name.localeCompare(b.name));
    if (!list.length) continue;
    const cols = Math.max(1, Math.min(5, Math.round(Math.sqrt(list.length * 0.8))));
    const colH = new Array(cols).fill(0) as number[];
    const local: Pos = {};
    for (const t of list) {
      const i = colH.indexOf(Math.min(...colH));
      local[t.name] = { x: i * (NODE_W + GAP_X), y: colH[i]! + 30 };
      colH[i]! += geo.get(t.name)!.h + GAP_Y;
    }
    const w = cols * (NODE_W + GAP_X) - GAP_X;
    const h = Math.max(...colH) + 30;
    if (cx > 0 && cx + w > MAX_W) {
      cx = 0;
      cy += rowH + CLUSTER_GAP;
      rowH = 0;
    }
    for (const [name, p] of Object.entries(local)) pos[name] = { x: cx + p.x, y: cy + p.y };
    cx += w + CLUSTER_GAP;
    rowH = Math.max(rowH, h);
  }
  return pos;
}

const charFit = (s: string, px: number, charW: number) => (s.length * charW <= px ? s : `${s.slice(0, Math.max(1, Math.floor(px / charW) - 1))}…`);

/* ------------------------------------------------------------------ Thành phần vẽ */

interface View {
  x: number;
  y: number;
  k: number;
}

const NodesLayer = memo(function NodesLayer({
  tables,
  geo,
  pos,
  selected,
  related,
  hovered,
  onNodeDown,
  onHover,
}: {
  tables: SqlSchemaTable[];
  geo: Map<string, NodeGeo>;
  pos: Pos;
  selected: string | null;
  related: Set<string> | null;
  hovered: string | null;
  onNodeDown: (e: React.PointerEvent, name: string) => void;
  onHover: (name: string | null) => void;
}) {
  return (
    <g>
      {tables.map((t) => {
        const p = pos[t.name];
        const g = geo.get(t.name);
        if (!p || !g) return null;
        const d = domainOf(t.name);
        const isSel = selected === t.name;
        const dim = related !== null && !related.has(t.name);
        const comment = (t as { comment?: string }).comment ?? '';
        return (
          <g
            key={t.name}
            transform={`translate(${p.x},${p.y})`}
            opacity={dim ? 0.18 : 1}
            className="cursor-pointer"
            onPointerDown={(e) => onNodeDown(e, t.name)}
            onPointerEnter={() => onHover(t.name)}
            onPointerLeave={() => onHover(null)}
          >
            <title>{`${t.name}${comment ? ` — ${comment}` : ''}\n${t.columns.length} cột · ${(t.foreignKeys ?? []).length} khoá ngoại`}</title>
            <rect x={3} y={4} width={NODE_W} height={g.h} rx={10} fill="#1a2332" opacity={0.08} />
            <rect width={NODE_W} height={g.h} rx={10} fill="#ffffff" stroke={isSel ? d.color : hovered === t.name ? '#7e8896' : '#e6e7eb'} strokeWidth={isSel ? 3 : 1.2} />
            <path d={`M0,10 a10,10 0 0 1 10,-10 h${NODE_W - 20} a10,10 0 0 1 10,10 v${HEAD_H - 10} h-${NODE_W} z`} fill={d.color} />
            <text x={12} y={17} fill="#fff" fontSize={12.5} fontWeight={700} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
              {charFit(t.name, NODE_W - 50, 7.6)}
            </text>
            <text x={12} y={32} fill="#fff" fillOpacity={0.85} fontSize={10}>
              {charFit(comment || d.label, NODE_W - 24, 5.4)}
            </text>
            <text x={NODE_W - 10} y={17} fill="#fff" fillOpacity={0.8} fontSize={10} textAnchor="end">
              {t.columns.length}
            </text>
            {g.rows.map((r, i) => {
              const y = HEAD_H + i * ROW_H;
              return (
                <g key={r.name} transform={`translate(0,${y})`}>
                  {i % 2 === 1 ? <rect x={1} width={NODE_W - 2} height={ROW_H} fill="#f9fafb" /> : null}
                  <text x={10} y={13} fontSize={10} fill={r.pk ? '#f59f00' : r.fk ? '#ae3ec9' : '#d8dee5'} fontWeight={700}>
                    {r.pk ? 'PK' : r.fk ? 'FK' : '•'}
                  </text>
                  <text x={32} y={13} fontSize={11} fill={r.pk ? '#92400e' : '#1a2332'} fontWeight={r.pk ? 700 : 500} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
                    {charFit(r.name, 140, 6.7)}
                  </text>
                  <text x={NODE_W - 10} y={13} fontSize={9.5} fill="#7e8896" textAnchor="end">
                    {charFit(r.type.replace('timestamp with time zone', 'timestamptz').replace('character varying', 'varchar'), 70, 5.2)}
                  </text>
                </g>
              );
            })}
            {g.hidden > 0 ? (
              <text x={32} y={HEAD_H + g.rows.length * ROW_H + 13} fontSize={10} fill="#7e8896" fontStyle="italic">
                + {g.hidden} cột khác
              </text>
            ) : null}
          </g>
        );
      })}
    </g>
  );
});

function rowY(geo: NodeGeo | undefined, col: string): number {
  if (!geo) return HEAD_H / 2;
  const i = geo.rows.findIndex((r) => r.name === col);
  return i >= 0 ? HEAD_H + i * ROW_H + ROW_H / 2 : HEAD_H / 2;
}

const EdgesLayer = memo(function EdgesLayer({
  rels,
  geo,
  pos,
  selected,
  hovered,
  related,
}: {
  rels: Rel[];
  geo: Map<string, NodeGeo>;
  pos: Pos;
  selected: string | null;
  hovered: string | null;
  related: Set<string> | null;
}) {
  const focus = selected ?? hovered;
  return (
    <g fill="none">
      {rels.map((r) => {
        const a = pos[r.from];
        const b = pos[r.to];
        if (!a || !b) return null;
        const active = focus !== null && (r.from === focus || r.to === focus);
        const dim = related !== null && !active;
        const ay = a.y + rowY(geo.get(r.from), r.fromCol);
        const by = b.y + rowY(geo.get(r.to), r.toCol);
        let d: string;
        if (r.from === r.to) {
          const x = a.x + NODE_W;
          d = `M${x},${ay} C${x + 60},${ay} ${x + 60},${by - 30} ${x},${by}`;
        } else {
          const rightward = b.x + NODE_W / 2 >= a.x + NODE_W / 2;
          const ax = rightward ? a.x + NODE_W : a.x;
          const bx = rightward ? b.x : b.x + NODE_W;
          const sameCol = Math.abs(a.x - b.x) < NODE_W;
          const c = Math.max(60, Math.abs(bx - ax) / 2);
          d = sameCol
            ? `M${a.x + NODE_W},${ay} C${a.x + NODE_W + 80},${ay} ${b.x + NODE_W + 80},${by} ${b.x + NODE_W},${by}`
            : `M${ax},${ay} C${ax + (rightward ? c : -c)},${ay} ${bx + (rightward ? -c : c)},${by} ${bx},${by}`;
        }
        const color = active ? (r.from === focus ? '#ae3ec9' : '#066fd1') : '#7e8896';
        return (
          <g key={r.id} opacity={dim ? 0.06 : active ? 1 : focus ? 0.35 : 0.55}>
            <title>{`${r.from}.${r.fromCol} → ${r.to}.${r.toCol}\n${r.name}\nKhi xoá: ${r.onDelete} · khi sửa khoá: ${r.onUpdate}`}</title>
            <path d={d} stroke="transparent" strokeWidth={10} />
            <path d={d} stroke={color} strokeWidth={active ? 2.4 : 1.3} markerEnd={active ? (r.from === focus ? 'url(#erd-arrow-out)' : 'url(#erd-arrow-in)') : 'url(#erd-arrow)'} />
          </g>
        );
      })}
    </g>
  );
});

/* ------------------------------------------------------------------ Sơ đồ */

export function ErdDiagram({ tables, loading }: { tables: SqlSchemaTable[]; loading?: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 640 });
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 0.6 });
  const [full, setFull] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [onlyRelated, setOnlyRelated] = useState(false);
  const [hiddenDomains, setHiddenDomains] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  const rels: Rel[] = useMemo(
    () =>
      tables.flatMap((t) =>
        (t.foreignKeys ?? []).map((f, i) => ({ id: `${t.name}:${f.name}:${f.column}:${i}`, name: f.name, from: t.name, fromCol: f.column, to: f.referencedTable, toCol: f.referencedColumn, onUpdate: f.onUpdate, onDelete: f.onDelete })),
      ),
    [tables],
  );
  const geo = useMemo(() => new Map(tables.map((t) => [t.name, nodeGeo(t, full)])), [tables, full]);
  const defaultPos = useMemo(() => autoLayout(tables, geo, rels), [tables, geo, rels]);
  const [moved, setMoved] = useState<Pos>({});
  useEffect(() => {
    try {
      setMoved(JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') as Pos);
    } catch {
      setMoved({});
    }
  }, []);
  const pos = useMemo(() => ({ ...defaultPos, ...Object.fromEntries(Object.entries(moved).filter(([k]) => defaultPos[k])) }), [defaultPos, moved]);

  const neighbors = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const r of rels) {
      if (!m.has(r.from)) m.set(r.from, new Set());
      if (!m.has(r.to)) m.set(r.to, new Set());
      m.get(r.from)!.add(r.to);
      m.get(r.to)!.add(r.from);
    }
    return m;
  }, [rels]);
  const related = useMemo(() => (selected ? new Set([selected, ...(neighbors.get(selected) ?? [])]) : null), [selected, neighbors]);

  const shownTables = useMemo(
    () => tables.filter((t) => !hiddenDomains.has(domainOf(t.name).key) && (!onlyRelated || !related || related.has(t.name))),
    [tables, hiddenDomains, onlyRelated, related],
  );
  const shownNames = useMemo(() => new Set(shownTables.map((t) => t.name)), [shownTables]);
  const shownRels = useMemo(() => rels.filter((r) => shownNames.has(r.from) && shownNames.has(r.to)), [rels, shownNames]);

  /* ---------------------------------------------------------------- Kích thước khung */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [fullscreen]);

  const bbox = useCallback(
    (names: string[]) => {
      let x1 = Infinity;
      let y1 = Infinity;
      let x2 = -Infinity;
      let y2 = -Infinity;
      for (const n of names) {
        const p = pos[n];
        const g = geo.get(n);
        if (!p || !g) continue;
        x1 = Math.min(x1, p.x);
        y1 = Math.min(y1, p.y);
        x2 = Math.max(x2, p.x + NODE_W);
        y2 = Math.max(y2, p.y + g.h);
      }
      return Number.isFinite(x1) ? { x1, y1, x2, y2 } : null;
    },
    [pos, geo],
  );

  const fitTo = useCallback(
    (names: string[], maxK = 1.2) => {
      const b = bbox(names);
      if (!b) return;
      const pad = 40;
      const k = Math.max(0.08, Math.min(maxK, (size.w - pad * 2) / (b.x2 - b.x1), (size.h - pad * 2) / (b.y2 - b.y1)));
      setView({ k, x: (size.w - (b.x2 - b.x1) * k) / 2 - b.x1 * k, y: (size.h - (b.y2 - b.y1) * k) / 2 - b.y1 * k });
    },
    [bbox, size],
  );
  const fitAll = useCallback(() => fitTo(shownTables.map((t) => t.name)), [fitTo, shownTables]);

  // Lần đầu có dữ liệu → vừa màn hình
  const didFit = useRef(false);
  useEffect(() => {
    if (!didFit.current && tables.length && size.w > 100) {
      didFit.current = true;
      fitAll();
    }
  }, [tables.length, size.w, fitAll]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    setView((v) => {
      const k = Math.max(0.08, Math.min(2.5, v.k * factor));
      const mx = cx ?? size.w / 2;
      const my = cy ?? size.h / 2;
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
    });
  }, [size]);

  /* ---------------------------------------------------------------- Lăn chuột */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // Bàn di chuột: cuộn 2 ngón = di chuyển, chụm/ctrl = phóng to
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.6 && e.deltaMode === 0 && Math.abs(e.deltaX) > 2) {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        return;
      }
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, fullscreen]);

  /* ---------------------------------------------------------------- Kéo: nền / thẻ bảng / chụm 2 ngón */
  const drag = useRef<
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
    | { kind: 'node'; name: string; sx: number; sy: number; px: number; py: number; moved: boolean }
    | null
  >(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; k: number } | null>(null);

  const onNodeDown = useCallback(
    (e: React.PointerEvent, name: string) => {
      e.stopPropagation();
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      (wrapRef.current as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
      const p = pos[name]!;
      drag.current = { kind: 'node', name, sx: e.clientX, sy: e.clientY, px: p.x, py: p.y, moved: false };
    },
    [pos],
  );

  const onDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    wrapRef.current?.setPointerCapture?.(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), k: view.k };
      drag.current = null;
      return;
    }
    drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
  };
  const onMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const r = wrapRef.current!.getBoundingClientRect();
      const target = Math.max(0.08, Math.min(2.5, (pinch.current.k * d) / pinch.current.d));
      zoomAt(target / view.k, (a!.x + b!.x) / 2 - r.left, (a!.y + b!.y) / 2 - r.top);
      return;
    }
    const s = drag.current;
    if (!s) return;
    const dx = e.clientX - s.sx;
    const dy = e.clientY - s.sy;
    if (!s.moved && Math.hypot(dx, dy) < 4) return;
    s.moved = true;
    if (s.kind === 'pan') setView((v) => ({ ...v, x: s.vx + dx, y: s.vy + dy }));
    else setMoved((m) => ({ ...m, [s.name]: { x: s.px + dx / view.k, y: s.py + dy / view.k } }));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const s = drag.current;
    drag.current = null;
    if (!s) return;
    if (s.kind === 'node') {
      if (!s.moved) setSelected((cur) => (cur === s.name ? null : s.name));
      else
        setMoved((m) => {
          try {
            localStorage.setItem(LAYOUT_KEY, JSON.stringify(m));
          } catch {
            /* bỏ qua */
          }
          return m;
        });
    } else if (!s.moved) setSelected(null);
  };

  const focusTable = useCallback(
    (name: string) => {
      setSelected(name);
      const p = pos[name];
      const g = geo.get(name);
      if (!p || !g) return;
      setView((v) => {
        const k = Math.max(v.k, 0.75);
        return { k, x: size.w / 2 - (p.x + NODE_W / 2) * k, y: size.h / 2 - (p.y + g.h / 2) * k };
      });
    },
    [pos, geo, size],
  );

  // Phím tắt: Esc bỏ chọn, F vừa màn hình, +/- phóng to
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        if (fullscreen) setFullscreen(false);
        setSelected(null);
      } else if (e.key === 'f' || e.key === 'F') fitAll();
      else if (e.key === '+' || e.key === '=') zoomAt(1.2);
      else if (e.key === '-') zoomAt(1 / 1.2);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [fitAll, zoomAt, fullscreen]);

  const resetLayout = () => {
    setMoved({});
    try {
      localStorage.removeItem(LAYOUT_KEY);
    } catch {
      /* bỏ qua */
    }
    setTimeout(fitAll, 0);
  };

  /* ---------------------------------------------------------------- Tìm bảng */
  const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const matches = useMemo(() => {
    const q = fold(search.trim());
    if (!q) return [];
    return tables
      .filter((t) => fold(`${t.name} ${(t as { comment?: string }).comment ?? ''} ${t.columns.map((c) => c.name).join(' ')}`).includes(q))
      .sort((a, b) => Number(!fold(a.name).includes(q)) - Number(!fold(b.name).includes(q)) || a.name.localeCompare(b.name))
      .slice(0, 12);
  }, [search, tables]);

  /* ---------------------------------------------------------------- Bản đồ thu nhỏ */
  const world = useMemo(() => bbox(shownTables.map((t) => t.name)), [bbox, shownTables]);
  const MM_W = 200;
  const MM_H = 130;
  const mm = world ? Math.min(MM_W / (world.x2 - world.x1 + 200), MM_H / (world.y2 - world.y1 + 200)) : 1;
  const mmToWorld = (mx: number, my: number) => (world ? { x: world.x1 - 100 + mx / mm, y: world.y1 - 100 + my / mm } : { x: 0, y: 0 });
  const onMinimap = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return;
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const w = mmToWorld(e.clientX - r.left, e.clientY - r.top);
    setView((v) => ({ ...v, x: size.w / 2 - w.x * v.k, y: size.h / 2 - w.y * v.k }));
  };

  const sel = selected ? tables.find((t) => t.name === selected) ?? null : null;
  const outgoing = sel ? rels.filter((r) => r.from === sel.name) : [];
  const incoming = sel ? rels.filter((r) => r.to === sel.name && r.from !== sel.name) : [];
  const domainCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tables) m.set(domainOf(t.name).key, (m.get(domainOf(t.name).key) ?? 0) + 1);
    return m;
  }, [tables]);

  return (
    <div className={cn('flex flex-col overflow-hidden rounded-xl border bg-[var(--card)]', fullscreen ? 'fixed inset-0 z-[80] rounded-none' : 'h-[calc(var(--qlbs-viewport-height,100dvh)-13rem)] min-h-[560px]')}>
      {/* Thanh công cụ */}
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches[0]) {
                focusTable(matches[0].name);
                setSearchOpen(false);
              }
            }}
            placeholder="Tìm bảng / cột / mô tả… (Enter để tới)"
            className="h-8 w-full rounded-lg border bg-[var(--background)] pl-8 pr-7 text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
          />
          {search ? (
            <button type="button" className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--muted-foreground)] hover:bg-[var(--muted)]" onClick={() => setSearch('')} aria-label="Xoá tìm kiếm">
              <X className="size-3.5" />
            </button>
          ) : null}
          {searchOpen && matches.length ? (
            <div className="absolute left-0 right-0 top-9 z-20 max-h-72 overflow-y-auto rounded-lg border bg-[var(--card)] py-1 shadow-xl">
              {matches.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-[var(--muted)]"
                  onClick={() => {
                    focusTable(t.name);
                    setSearchOpen(false);
                  }}
                >
                  <span className="size-2.5 shrink-0 rounded-sm" style={{ background: domainOf(t.name).color }} />
                  <span className="font-mono font-semibold">{t.name}</span>
                  <span className="truncate text-[var(--muted-foreground)]">{(t as { comment?: string }).comment}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center rounded-lg border">
          <ToolBtn title="Thu nhỏ (−)" onClick={() => zoomAt(1 / 1.25)}>
            <Minus />
          </ToolBtn>
          <button type="button" className="w-12 text-center text-xs tabular-nums text-[var(--muted-foreground)] hover:text-[var(--foreground)]" title="Về 100%" onClick={() => zoomAt(1 / view.k)}>
            {Math.round(view.k * 100)}%
          </button>
          <ToolBtn title="Phóng to (+)" onClick={() => zoomAt(1.25)}>
            <Plus />
          </ToolBtn>
        </div>
        <ToolBtn bordered title="Vừa màn hình (F)" onClick={fitAll}>
          <Maximize2 /> <span className="hidden md:inline">Vừa màn hình</span>
        </ToolBtn>
        <ToolBtn bordered active={full} title={full ? 'Chỉ hiện cột khoá (PK/FK)' : 'Hiện mọi cột'} onClick={() => setFull((v) => !v)}>
          {full ? <Rows4 /> : <Rows3 />} <span className="hidden md:inline">{full ? 'Mọi cột' : 'Cột khoá'}</span>
        </ToolBtn>
        <ToolBtn
          bordered
          active={onlyRelated}
          disabled={!selected}
          title="Chỉ hiện bảng đang chọn và các bảng liên kết"
          onClick={() => {
            setOnlyRelated((v) => !v);
            if (selected && related) setTimeout(() => fitTo([...related], 1.1), 0);
          }}
        >
          <Focus /> <span className="hidden md:inline">Chỉ bảng liên quan</span>
        </ToolBtn>
        <ToolBtn bordered title="Xếp lại bố cục mặc định" onClick={resetLayout}>
          <RotateCcw /> <span className="hidden lg:inline">Xếp lại</span>
        </ToolBtn>
        <div className="ml-auto flex items-center gap-2">
          <span className="hidden text-xs text-[var(--muted-foreground)] xl:inline">Lăn chuột: phóng to · Kéo nền: di chuyển · Kéo bảng: sắp xếp · Bấm bảng: xem liên kết</span>
          <ToolBtn bordered title={fullscreen ? 'Thoát toàn màn hình (Esc)' : 'Toàn màn hình'} onClick={() => setFullscreen((v) => !v)}>
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </ToolBtn>
        </div>
      </div>

      {/* Chú giải phân hệ (bấm để ẩn/hiện) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5 text-[11px]">
        {ERD_DOMAINS.filter((d) => domainCount.get(d.key)).map((d) => {
          const off = hiddenDomains.has(d.key);
          return (
            <button
              key={d.key}
              type="button"
              onClick={() =>
                setHiddenDomains((s) => {
                  const n = new Set(s);
                  if (n.has(d.key)) n.delete(d.key);
                  else n.add(d.key);
                  return n;
                })
              }
              className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 transition', off ? 'opacity-40 line-through' : 'hover:bg-[var(--muted)]')}
              title={off ? 'Hiện phân hệ này' : 'Ẩn phân hệ này'}
            >
              <span className="size-2.5 rounded-sm" style={{ background: d.color }} />
              {d.label}
              <span className="text-[var(--muted-foreground)]">{domainCount.get(d.key)}</span>
            </button>
          );
        })}
        <span className="ml-auto inline-flex items-center gap-3 text-[var(--muted-foreground)]">
          <span className="inline-flex items-center gap-1">
            <KeyRound className="size-3 text-amber-600" /> PK
          </span>
          <span className="inline-flex items-center gap-1">
            <GitBranch className="size-3 text-violet-600" /> FK → bảng được tham chiếu
          </span>
        </span>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={wrapRef}
          className="absolute inset-0 touch-none select-none overflow-hidden"
          style={{ backgroundColor: 'var(--muted)', backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)', backgroundSize: `${22 * view.k}px ${22 * view.k}px`, backgroundPosition: `${view.x}px ${view.y}px`, cursor: drag.current?.kind === 'pan' ? 'grabbing' : 'grab' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {loading ? <div className="absolute inset-0 flex items-center justify-center text-sm text-[var(--muted-foreground)]">Đang đọc cấu trúc CSDL…</div> : null}
          <svg width={size.w} height={size.h} className="block">
            <defs>
              <marker id="erd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#7e8896" />
              </marker>
              <marker id="erd-arrow-out" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#ae3ec9" />
              </marker>
              <marker id="erd-arrow-in" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#066fd1" />
              </marker>
            </defs>
            <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
              <EdgesLayer rels={shownRels} geo={geo} pos={pos} selected={selected} hovered={hovered} related={related} />
              <NodesLayer tables={shownTables} geo={geo} pos={pos} selected={selected} related={related} hovered={hovered} onNodeDown={onNodeDown} onHover={setHovered} />
            </g>
          </svg>
        </div>

        {/* Bản đồ thu nhỏ */}
        {world ? (
          <div className="absolute bottom-3 left-3 rounded-lg border bg-white/90 p-1 shadow-md backdrop-blur" onPointerDown={(e) => e.stopPropagation()}>
            <svg width={MM_W} height={MM_H} className="cursor-pointer" onPointerDown={onMinimap} onPointerMove={onMinimap}>
              {shownTables.map((t) => {
                const p = pos[t.name];
                const g = geo.get(t.name);
                if (!p || !g) return null;
                return (
                  <rect
                    key={t.name}
                    x={(p.x - world.x1 + 100) * mm}
                    y={(p.y - world.y1 + 100) * mm}
                    width={Math.max(2, NODE_W * mm)}
                    height={Math.max(2, g.h * mm)}
                    fill={domainOf(t.name).color}
                    opacity={related && !related.has(t.name) ? 0.2 : 0.85}
                    rx={1}
                  />
                );
              })}
              <rect
                x={(-view.x / view.k - world.x1 + 100) * mm}
                y={(-view.y / view.k - world.y1 + 100) * mm}
                width={(size.w / view.k) * mm}
                height={(size.h / view.k) * mm}
                fill="rgba(14,165,233,0.08)"
                stroke="#066fd1"
                strokeWidth={1.2}
              />
            </svg>
          </div>
        ) : null}

        {/* Bảng chi tiết bảng đang chọn */}
        {sel ? (
          <aside className="absolute bottom-3 right-3 top-3 flex w-[min(360px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border bg-[var(--card)] shadow-xl" onPointerDown={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-2 px-3.5 py-3 text-white" style={{ background: domainOf(sel.name).color }}>
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-sm font-bold">{sel.name}</div>
                <div className="text-[11px] opacity-90">{(sel as { comment?: string }).comment || domainOf(sel.name).label}</div>
                <div className="mt-1 text-[11px] opacity-80">
                  {sel.columns.length} cột · PK: {sel.primaryKey.join(', ') || '—'}
                </div>
              </div>
              <button type="button" className="rounded p-1 hover:bg-white/20" title="Căn giữa bảng" onClick={() => focusTable(sel.name)}>
                <Crosshair className="size-4" />
              </button>
              <button type="button" className="rounded p-1 hover:bg-white/20" title="Đóng (Esc)" onClick={() => setSelected(null)}>
                <X className="size-4" />
              </button>
            </div>
            <div className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
              <RelList title={`Tham chiếu tới (${outgoing.length})`} icon={<ArrowUpRight className="size-3.5 text-violet-600" />} empty="Không có khoá ngoại">
                {outgoing.map((r) => (
                  <RelRow key={r.id} onClick={() => focusTable(r.to)} color={domainOf(r.to).color} main={`${r.fromCol} → ${r.to}.${r.toCol}`} sub={`Xoá: ${r.onDelete} · Sửa: ${r.onUpdate}`} />
                ))}
              </RelList>
              <RelList title={`Được tham chiếu bởi (${incoming.length})`} icon={<ArrowDownLeft className="size-3.5 text-sky-600" />} empty="Chưa bảng nào tham chiếu tới">
                {incoming.map((r) => (
                  <RelRow key={r.id} onClick={() => focusTable(r.from)} color={domainOf(r.from).color} main={`${r.from}.${r.fromCol} → ${r.toCol}`} sub={`Xoá: ${r.onDelete} · Sửa: ${r.onUpdate}`} />
                ))}
              </RelList>
              <div>
                <div className="mb-1 font-semibold">Cột ({sel.columns.length})</div>
                <div className="divide-y rounded-lg border">
                  {sel.columns.map((c) => {
                    const fk = (sel.foreignKeys ?? []).find((f) => f.column === c.name);
                    const comment = (c as { comment?: string }).comment;
                    return (
                      <div key={c.name} className="flex items-start gap-2 px-2 py-1.5">
                        <span className={cn('mt-px w-5 shrink-0 text-[10px] font-bold', c.primaryKey ? 'text-amber-600' : fk ? 'text-violet-600' : 'text-[var(--muted-foreground)]')}>{c.primaryKey ? 'PK' : fk ? 'FK' : '•'}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-mono font-semibold">{c.name}</span>
                            <span className="text-[10px] text-[var(--muted-foreground)]">
                              {c.type}
                              {c.nullable ? '' : ' · bắt buộc'}
                            </span>
                          </div>
                          {comment ? <div className="text-[11px] text-[var(--muted-foreground)]">{comment}</div> : null}
                          {fk ? (
                            <button type="button" className="text-[11px] text-violet-700 hover:underline" onClick={() => focusTable(fk.referencedTable)}>
                              → {fk.referencedTable}.{fk.referencedColumn}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function ToolBtn({ children, title, onClick, bordered, active, disabled }: { children: React.ReactNode; title: string; onClick: () => void; bordered?: boolean; active?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 px-2 text-xs transition-colors disabled:opacity-40 [&_svg]:size-4',
        bordered && 'rounded-lg border',
        active ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--accent-foreground)]' : 'hover:bg-[var(--muted)]',
      )}
    >
      {children}
    </button>
  );
}

function RelList({ title, icon, empty, children }: { title: string; icon: React.ReactNode; empty: string; children: React.ReactNode[] }) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 font-semibold">
        {icon} {title}
      </div>
      {children.length ? <div className="space-y-1">{children}</div> : <div className="rounded-lg bg-[var(--muted)] px-2 py-1.5 text-[var(--muted-foreground)]">{empty}</div>}
    </div>
  );
}

function RelRow({ main, sub, color, onClick }: { main: string; sub: string; color: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left hover:bg-[var(--muted)]">
      <span className="mt-1 size-2.5 shrink-0 rounded-sm" style={{ background: color }} />
      <span className="min-w-0">
        <span className="block break-all font-mono font-medium">{main}</span>
        <span className="text-[10.5px] text-[var(--muted-foreground)]">{sub}</span>
      </span>
    </button>
  );
}
