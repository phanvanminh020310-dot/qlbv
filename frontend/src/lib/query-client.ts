import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
});

export function clearSensitiveSessionState() {
  queryClient.cancelQueries();
  queryClient.clear();
  if (typeof window === 'undefined') return;
  const exact = new Set(['hsba-draft', 'qlbs.sql-console.history.v1']);
  for (let i = window.localStorage.length - 1; i >= 0; i--) {
    const key = window.localStorage.key(i);
    if (key && (exact.has(key) || key.startsWith('qlbs-inv-'))) window.localStorage.removeItem(key);
  }
}
