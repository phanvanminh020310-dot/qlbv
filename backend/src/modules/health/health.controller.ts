import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { Public, RequirePermissions } from '../../common/decorators';
import { APP_ROOT, config } from '../../config/env';
import { DbService } from '../../db/db.service';
import { CacheService } from '../../infra/cache/cache.service';
import { QueueService } from '../../infra/queue/queue.service';

interface CheckResult {
  ok: boolean;
  latencyMs?: number;
  [key: string]: unknown;
}

@ApiTags('Hệ thống')
@Controller()
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly db: DbService,
    private readonly cache: CacheService,
    private readonly queue: QueueService,
  ) {}

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'Kiểm tra tình trạng hệ thống' })
  async health() {
    const db = await this.db.health();
    const cache = await this.cache.health();
    const ok = db.ok && cache.ok;
    if (!ok) throw new ServiceUnavailableException({ status: 'degraded' });
    return { status: 'ok' };
  }

  @Public()
  @Get('ready')
  @ApiOperation({ summary: 'Sẵn sàng nhận lưu lượng (dùng cho health check của Docker)' })
  async ready() {
    const db = await this.db.health();
    if (!db.ok) throw new ServiceUnavailableException({ status: 'not-ready' });
    return { status: 'ready' };
  }

  @Public()
  @Get('version')
  @ApiOperation({ summary: 'Thông tin phiên bản' })
  version() {
    return { name: 'QLBS', version: '1.0.0' };
  }

  @RequirePermissions('system.info.view')
  @Get('system/info')
  @ApiOperation({ summary: 'Thông tin cấu hình hệ thống (không lộ bí mật)' })
  async info() {
    const [tables] = await this.db.db.execute<{ total: number }>(
      sql`select count(*)::int as total from information_schema.tables where table_schema = 'public'`,
    ).then((r) => (r as unknown as { rows: { total: number }[] }).rows ?? []);
    return {
      database: {
        tables: tables?.total ?? 0,
        poolMax: config.database.poolMax,
      },
      cache: this.cache.stats(),
      queue: await this.queue.stats(),
      features: {
        swagger: config.swagger,
        queueDriver: config.queue.driver,
        cacheDriver: config.redis.driver,
      },
    };
  }
}
