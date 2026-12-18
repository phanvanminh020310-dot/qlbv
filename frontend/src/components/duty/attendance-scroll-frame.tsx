"use client";
/** Bảng chấm công dùng khung cuộn chung + điều hướng ô bằng phím mũi tên. */
import type { ReactNode } from 'react';
import { TableScrollFrame } from '@/components/ui/table-scroll-frame';
export function AttendanceScrollFrame({ className = '', children }: { className?: string; children: ReactNode }) {
  return <TableScrollFrame className={className} keyboardNav>{children}</TableScrollFrame>;
}
