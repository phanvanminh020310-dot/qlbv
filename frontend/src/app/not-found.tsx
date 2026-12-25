import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">Không tìm thấy trang</h1>
        <p className="mt-2 text-[13px] text-[var(--muted-foreground)]">Đường dẫn có thể đã đổi hoặc nội dung đã bị xoá.</p>
        <Link href="/dashboard" className="mt-4 inline-flex h-9 items-center rounded bg-[var(--primary)] px-4 text-[13px] font-medium text-white hover:bg-[var(--primary-hover)]">Về trang chủ</Link>
      </div>
    </main>
  );
}
