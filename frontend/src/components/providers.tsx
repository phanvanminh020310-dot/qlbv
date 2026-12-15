'use client';

import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { queryClient } from '@/lib/query-client';
import { Toaster } from 'sonner';
import { MaintenanceOverlay } from './maintenance-overlay';
import { PwaInstallPrompt } from './pwa-install-prompt';
import { MobileViewportStabilizer } from './mobile-viewport-stabilizer';
import { BrandingDocumentAssets } from './branding-document-assets';
import { ConfirmHost } from './ui/confirm-host';

/**
 * Bọc ứng dụng với React Query (cache dữ liệu, tự làm mới) và khu vực hiện thông báo.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <BrandingDocumentAssets />
      <MobileViewportStabilizer />
      {children}
      <Toaster
        position="bottom-right"
        closeButton
        toastOptions={{
          style: {
            background: 'var(--card)',
            color: 'var(--foreground)',
            border: '1px solid var(--border)',
            borderRadius: '6px',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
            fontSize: '13px',
            fontWeight: 500,
            padding: '10px 14px',
          },
          classNames: {
            success: '!border-l-[3px] !border-l-[var(--success)]',
            error: '!border-l-[3px] !border-l-[var(--danger)]',
            warning: '!border-l-[3px] !border-l-[var(--warning)]',
          },
        }}
      />
      <ConfirmHost />
      <MaintenanceOverlay />
      <PwaInstallPrompt />
    </QueryClientProvider>
  );
}
