'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';

/** Một trang lỗi thì menu và thanh công cụ vẫn còn, người dùng sang được phân hệ khác. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="mx-auto mt-10 max-w-lg rounded-lg border bg-[var(--card)] p-6 shadow-sm">
      <h1 className="text-lg font-semibold">Trang này gặp lỗi khi hiển thị</h1>
      <p className="mt-2 text-[13px] leading-relaxed text-[var(--muted-foreground)]">
        Dữ liệu đã lưu không bị ảnh hưởng. Bấm Thử lại; nếu vẫn lỗi, tải lại trang hoặc báo bộ phận CNTT
        {error.digest ? <> kèm mã <b className="font-mono text-[var(--foreground)]">{error.digest}</b></> : null}.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={reset}>Thử lại</Button>
        <Button variant="outline" onClick={() => window.location.reload()}>Tải lại trang</Button>
        <Link href="/dashboard" className="inline-flex h-8 items-center px-3 text-[12.5px] font-medium text-[var(--accent-foreground)] hover:underline">Về trang chủ</Link>
      </div>
    </div>
  );
}
