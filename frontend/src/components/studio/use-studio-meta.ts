import { useQuery } from '@tanstack/react-query';
import { studioApi } from '@/lib/studio';

/** Tách khỏi studio-page để trang chủ không phải tải cả bộ thiết kế và thư viện biểu đồ. */
export function useStudioMeta() {
  return useQuery({
    queryKey: ['studio', 'sources'],
    queryFn: studioApi.sources,
    staleTime: 5 * 60_000,
  });
}
