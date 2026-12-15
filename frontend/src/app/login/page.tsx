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
    <div className="app-viewport-min flex items-center justify-center bg-[var(--login-background)] px-[max(24px,env(safe-area-inset-left))] py-[max(24px,env(safe-area-inset-top))] text-[14px] leading-[1.4286] [background-image:radial-gradient(ellipse_60%_80%_at_20%_30%,rgb(26_187_156/0.06),transparent),radial-gradient(ellipse_60%_80%_at_80%_70%,rgb(66_153_225/0.05),transparent)]">
      <div className="w-full max-w-[400px]">
        <form
          onSubmit={onSubmit}
          className="w-full rounded-lg border border-[var(--login-card-border)] bg-[var(--login-card)] p-8 text-[var(--login-foreground)] shadow-[var(--login-shadow)]"
        >
          <div className="mb-6 flex items-center gap-2.5">
            <div className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-[7px] bg-[var(--login-primary)] text-white">
              <Hospital className="size-4" strokeWidth={1.5} />
              {branding?.logo ? <img src={branding.logo} alt="" className="absolute inset-0 size-full bg-white object-contain" onError={(event) => { event.currentTarget.style.display = 'none'; }} /> : null}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold leading-[1.4286] tracking-[-0.2px]">{branding?.name ?? 'QLBS'}</div>
              <div className="truncate text-[13px] font-normal leading-[1.4286] text-[var(--login-muted-foreground)]">{branding?.subtitle ?? 'Quản lý bệnh viện'}</div>
            </div>
          </div>

          <h1 className="mb-1 text-[20px] font-semibold leading-[1.4286] tracking-[-0.3px]">Đăng nhập hệ thống</h1>
          <p className="mb-6 text-[13px] leading-[1.4286] text-[var(--login-muted-foreground)]">
            Dùng tài khoản được cấp bởi quản trị viên bệnh viện
          </p>

          <div className="mb-4">
            <Label htmlFor="username" className="mb-1.5 block text-[12px] font-medium leading-[1.4286]">Tên đăng nhập</Label>
            <div className="relative">
              <User className="pointer-events-none absolute left-[11px] top-1/2 size-[14px] -translate-y-1/2 text-[var(--login-input-icon)]" strokeWidth={1.5} />
              <Input
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                autoComplete="username"
                required
                autoFocus
                className="h-9 rounded border !border-[var(--login-input-border)] bg-[var(--login-input-background)] px-3 pl-9 text-[13px] leading-[1.4286] shadow-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--login-placeholder)] not-focus:hover:!border-[var(--login-input-icon)] focus:!border-[var(--login-primary)] focus:shadow-[0_0_0_3px_var(--login-ring)] focus:outline-none focus-visible:!ring-0"
              />
            </div>
          </div>

          <div className="mb-4">
            <Label htmlFor="password" className="mb-1.5 block text-[12px] font-medium leading-[1.4286]">Mật khẩu</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-[11px] top-1/2 size-[14px] -translate-y-1/2 text-[var(--login-input-icon)]" strokeWidth={1.5} />
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
                className="h-9 rounded border !border-[var(--login-input-border)] bg-[var(--login-input-background)] px-3 pl-9 text-[13px] leading-[1.4286] shadow-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--login-placeholder)] not-focus:hover:!border-[var(--login-input-icon)] focus:!border-[var(--login-primary)] focus:shadow-[0_0_0_3px_var(--login-ring)] focus:outline-none focus-visible:!ring-0"
              />
            </div>
          </div>

          {error ? (
            <div className="mb-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] leading-[1.4286] text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              {error}
            </div>
          ) : null}

          <Button
            type="submit"
            className="h-[38px] w-full rounded border border-[var(--login-primary-hover)] !bg-[var(--login-primary)] px-3 text-[12.5px] font-medium leading-none !text-[var(--login-primary-foreground)] shadow-none transition-[background-color,border-color,box-shadow] duration-150 hover:!bg-[var(--login-primary-hover)] focus-visible:shadow-[0_0_0_3px_var(--login-ring)] focus-visible:!ring-0"
            size="lg"
            loading={loading}
          >
            Đăng nhập
          </Button>

          <p className="mt-5 text-center text-[12.5px] leading-[1.4286] text-[var(--login-muted-foreground)]">
            <span className="font-medium text-[var(--login-primary)]">Quên mật khẩu?</span>{' '}
            Liên hệ phòng Công nghệ thông tin để được cấp lại.
          </p>
        </form>

        <p className="mt-4 text-center text-[12px] leading-[1.4286] text-[var(--login-muted-foreground)]">
          Hệ thống dùng nội bộ — {branding?.hospitalName ?? 'Bệnh viện'}
        </p>
      </div>
    </div>
  );
}
