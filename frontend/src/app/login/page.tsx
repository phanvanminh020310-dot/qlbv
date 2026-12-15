'use client';

import { Hospital, Lock, User } from 'lucide-react';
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
    <div className="app-viewport-min app-safe-page flex items-center justify-center bg-[var(--login-background)] px-4 py-10">
      <div className="w-full max-w-[440px]">
        <form
          onSubmit={onSubmit}
          className="w-full rounded-xl border border-[var(--login-card-border)] bg-[var(--login-card)] p-7 text-[var(--login-foreground)] shadow-[var(--login-shadow)] sm:p-10"
        >
          <div className="flex items-center gap-3">
            <div className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--login-primary)] text-white">
              <Hospital className="size-6" />
              {branding?.logo ? <img src={branding.logo} alt="" className="absolute inset-0 size-full bg-white object-contain" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : null}
            </div>
            <div className="min-w-0">
              <div className="truncate text-lg font-semibold leading-tight">{branding?.name ?? 'QLBS'}</div>
              <div className="truncate text-xs text-[var(--login-muted-foreground)]">{branding?.subtitle ?? 'Quản lý bệnh viện'}</div>
            </div>
          </div>

          <h1 className="mt-8 text-[28px] font-bold leading-tight tracking-tight">Đăng nhập hệ thống</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--login-muted-foreground)]">
            Dùng tài khoản được cấp bởi quản trị viên bệnh viện
          </p>

          <div className="mt-7 space-y-2">
            <Label htmlFor="username" className="text-sm font-medium">Tên đăng nhập</Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[var(--login-input-icon)]" />
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
                autoFocus
                className="h-12 rounded-md border-[var(--login-input-border)] bg-[var(--login-input-background)] pl-11 text-[15px] shadow-none placeholder:text-[var(--login-placeholder)] focus-visible:border-[var(--login-primary)] focus-visible:!ring-[var(--login-ring)]"
              />
            </div>
          </div>

          <div className="mt-5 space-y-2">
            <Label htmlFor="password" className="text-sm font-medium">Mật khẩu</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[var(--login-input-icon)]" />
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
                className="h-12 rounded-md border-[var(--login-input-border)] bg-[var(--login-input-background)] pl-11 text-[15px] shadow-none placeholder:text-[var(--login-placeholder)] focus-visible:border-[var(--login-primary)] focus-visible:!ring-[var(--login-ring)]"
              />
            </div>
          </div>

          {error ? (
            <div className="mt-5 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <Button
            type="submit"
            className="mt-7 h-12 w-full rounded-md !bg-[var(--login-primary)] text-[15px] font-medium !text-[var(--login-primary-foreground)] shadow-none hover:!bg-[var(--login-primary-hover)] focus-visible:!ring-[var(--login-ring)]"
            size="lg"
            loading={loading}
          >
            Đăng nhập
          </Button>

          <p className="mt-6 text-center text-sm text-[var(--login-muted-foreground)]">
            <span className="font-medium text-[var(--login-primary-hover)] dark:text-[var(--login-primary)]">Quên mật khẩu?</span>{' '}
            Liên hệ phòng Công nghệ thông tin để được cấp lại.
          </p>
        </form>

        <p className="mt-5 text-center text-xs text-[var(--login-muted-foreground)]">
          Hệ thống dùng nội bộ — {branding?.hospitalName ?? 'Bệnh viện'}
        </p>
      </div>
    </div>
  );
}
