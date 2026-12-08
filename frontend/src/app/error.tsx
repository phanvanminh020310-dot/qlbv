'use client';
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="flex min-h-screen items-center justify-center p-6"><div className="max-w-md space-y-3 text-center"><h1 className="text-lg font-semibold">Đã xảy ra lỗi</h1><p className="text-sm text-[var(--muted-foreground)]">Trang chưa tải được. Hãy thử lại; nếu vẫn lỗi, báo bộ phận CNTT.</p><button type="button" onClick={reset} className="rounded-lg bg-[var(--primary)] px-4 py-2 text-sm font-medium text-[var(--primary-foreground)]">Thử lại</button></div></main>;
}
