'use client';

import { Hospital, LogIn } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { tokenStore } from '@/lib/api';
import { getPublicBranding, PUBLIC_BRANDING_QUERY } from '@/lib/branding';

export default function LoginPage() {
  const router = useRouter();
  const login = useAuth((s) => s.login);
  const loading = useAuth((s) => s.loading);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const { data: branding } = useQuery({
    queryKey: PUBLIC_BRANDING_QUERY,
    queryFn: getPublicBranding,
    staleTime: 300_000,
  });

  useEffect(() => {
    if (tokenStore.access) router.replace('/dashboard');
  }, [router]);

  const onSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError('');
    try {
      const user = await login(username.trim(), password);
      toast.success(`Xin chào ${user.fullName}`);
      router.replace('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="app-viewport-min app-safe-page grid lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r bg-gradient-to-br from-[#e3f6ec] via-[#f4fbf7] to-[#e6f0ff] p-10 text-[var(--foreground)] lg:flex dark:from-[#0f2e22] dark:via-[var(--card)] dark:to-[#10203a]">
        <div className="flex items-center gap-3">
          <div className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[var(--primary)] text-white shadow-sm">
            <Hospital className="size-6" />
            {branding?.logo ? <img src={branding.logo} alt="" className="absolute inset-0 size-full bg-white object-contain" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : null}
          </div>
          <div>
            <div className="text-lg font-semibold">{branding?.name ?? 'QLBS'}</div>
            <div className="text-xs text-[var(--muted-foreground)]">{branding?.subtitle ?? 'Quản lý bệnh viện'}</div>
          </div>
        </div>
        <div className="relative max-w-md">
          <div className="mb-3 inline-flex rounded-full border border-emerald-200 bg-white/80 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-800 dark:bg-transparent dark:text-emerald-300">Hệ thống quản lý bệnh viện</div>
          <div className="text-3xl font-bold leading-tight tracking-tight">{branding?.hospitalName ?? 'Bệnh viện'}</div>
          <div className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">Hồ sơ bệnh án · Báo cáo khoa · Lịch trực · Chấm công · Tài sản — tất cả trên một nền tảng.</div>
        </div>
        <div className="pointer-events-none absolute -bottom-24 -right-16 size-72 rounded-full bg-emerald-200/40 blur-3xl dark:bg-emerald-500/10" />
        <div className="relative text-xs text-[var(--muted-foreground)]">Hệ thống dùng nội bộ — {branding?.hospitalName ?? 'Bệnh viện'}</div>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={onSubmit} className="w-full max-w-sm space-y-5">
          <div className="space-y-1 text-center lg:text-left">
            <div className="flex items-center justify-center gap-2 lg:justify-start">
              <div className="relative flex size-6 shrink-0 items-center justify-center overflow-hidden lg:hidden">
                <Hospital className="size-6 text-[var(--primary)]" />
                {branding?.logo ? <img src={branding.logo} alt="" className="absolute inset-0 size-full bg-white object-contain" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : null}
              </div>
              <span className="text-xl font-semibold">Đăng nhập hệ thống</span>
            </div>
            <p className="text-sm text-[var(--muted-foreground)]">
              Dùng tài khoản được cấp bởi quản trị viên bệnh viện
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="username">Tên đăng nhập</Label>
            <Input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              autoComplete="username"
              required
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Mật khẩu</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />
          </div>

          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <Button type="submit" className="w-full" size="lg" loading={loading}>
            <LogIn /> Đăng nhập
          </Button>

          <p className="text-center text-xs text-[var(--muted-foreground)]">
            Quên mật khẩu? Liên hệ phòng Công nghệ thông tin để được cấp lại.
          </p>
        </form>
      </div>
    </div>
  );
}
