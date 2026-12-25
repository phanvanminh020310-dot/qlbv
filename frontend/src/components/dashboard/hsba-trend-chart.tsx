'use client';

/** Biểu đồ tách riêng để trang chủ hiện số liệu ngay, thư viện vẽ (~100 KB) tải sau. */
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export default function HsbaTrendChart({ data }: { data: Array<{ label: string; total: number; completed: number }> }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 12, right: 8, left: -18, bottom: 0 }}>
        <defs>
          <linearGradient id="dashboardTotal" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#066fd1" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#066fd1" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="dashboardDone" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#1abb9c" stopOpacity={0.28} />
            <stop offset="100%" stopColor="#1abb9c" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} minTickGap={22} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ borderRadius: 12, borderColor: 'var(--border)', background: 'var(--card)', fontSize: 12 }} labelStyle={{ color: 'var(--muted-foreground)' }} />
        <Area type="monotone" dataKey="total" name="Phát sinh" stroke="#066fd1" strokeWidth={2.5} fill="url(#dashboardTotal)" />
        <Area type="monotone" dataKey="completed" name="Hoàn tất" stroke="#1abb9c" strokeWidth={2.5} fill="url(#dashboardDone)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
