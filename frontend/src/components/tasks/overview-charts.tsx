'use client';

import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { STATUS_COLOR, tasksApi } from '@/lib/tasks';

/** Biểu đồ trang tổng quan công việc — tách riêng để thư viện biểu đồ chỉ tải khi cần vẽ. */
type Stats = NonNullable<Awaited<ReturnType<typeof tasksApi.summary>>['stats']>;

const PRIORITY_COLOR: Record<string, string> = { LOW: '#7e8896', NORMAL: '#4299e1', HIGH: '#f59f00', URGENT: '#d63939' };
const TICK = { fontSize: 11, fill: 'var(--text-muted)' };
const TOOLTIP = {
  contentStyle: { background: 'var(--card)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--foreground)', fontSize: 12 },
  itemStyle: { color: 'var(--foreground)' },
  cursor: { fill: 'var(--accent)' },
};

export function ActivityChart({ series }: { series: Stats['series'] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={series} margin={{ top: 4, right: 8, bottom: 4, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={TICK} minTickGap={16} stroke="var(--border)" />
        <YAxis allowDecimals={false} tick={TICK} stroke="var(--border)" />
        <Tooltip {...TOOLTIP} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="done" name="Hoàn thành" fill="#2fb344" />
        <Bar dataKey="late" name="Trong đó trễ hạn" fill="#f76707" />
        <Line type="monotone" dataKey="assigned" name="Được giao" stroke="#169f85" strokeWidth={2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function StatusChart({ data }: { data: Stats['byStatus'] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie data={data} dataKey="count" nameKey="label" innerRadius={45} outerRadius={80} paddingAngle={2} stroke="var(--card)">
          {data.map((s) => <Cell key={s.status} fill={STATUS_COLOR[s.status]} />)}
        </Pie>
        <Tooltip {...TOOLTIP} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function PriorityChart({ data }: { data: Stats['byPriority'] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 4, right: 8, bottom: 4, left: -20 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={TICK} stroke="var(--border)" />
        <YAxis allowDecimals={false} tick={TICK} stroke="var(--border)" />
        <Tooltip {...TOOLTIP} />
        <Bar dataKey="count" name="Số việc">{data.map((p) => <Cell key={p.priority} fill={PRIORITY_COLOR[p.priority]} />)}</Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
