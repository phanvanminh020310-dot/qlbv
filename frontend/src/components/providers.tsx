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
      <Toaster position="top-right" richColors closeButton />
      <ConfirmHost />
      <MaintenanceOverlay />
      <PwaInstallPrompt />
    </QueryClientProvider>
  );
}
