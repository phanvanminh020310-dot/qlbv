/**
 * Cảnh báo chủ động cho người vận hành hệ thống.
 *
 * Tác vụ nền hỏng (nhất là sao lưu) trước đây chỉ nằm trong lịch sử chạy: không ai mở trang đó thì
 * không ai biết. Lớp này gửi thông báo vào chuông của quản trị viên, mỗi sự cố tối đa một lần/ngày.
 */
import { Injectable, Logger } from '@nestjs/common';
import { and, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { DbService } from '../../db/db.service';
import { notifications, permissions, rolePermissions, roles, userRoles, users } from '../../db/schema';
import { NotificationCenterService } from '../notifications/notification-center.service';

const REPEAT_AFTER_MS = 20 * 3_600_000;

export interface SystemAlert {
  /** Khoá sự cố để không nhắc lặp, vd `job:BACKUP_HANG_NGAY`. */
  key: string;
  title: string;
  body: string;
  level: 'WARNING' | 'ERROR';
  link: string;
  /** Quyền cần có để nhận cảnh báo (quản trị cao nhất luôn nhận). */
  permission: string;
}

@Injectable()
export class SystemAlertsService {
  private readonly logger = new Logger(SystemAlertsService.name);

  constructor(
    private readonly db: DbService,
    private readonly center: NotificationCenterService,
  ) {}

  /** Trả về số người được báo; lỗi gửi cảnh báo không bao giờ làm hỏng tác vụ đang chạy. */
  async raise(alert: SystemAlert): Promise<number> {
    try {
      const [recent] = await this.db.db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(
          gt(notifications.createdAt, new Date(Date.now() - REPEAT_AFTER_MS)),
          eq(notifications.module, 'SYSTEM'),
          eq(notifications.entityId, alert.key),
        ))
        .limit(1);
      if (recent) return 0;
      const targets = await this.audience(alert.permission);
      await this.center.notify(targets, {
        title: alert.title, body: alert.body.slice(0, 600), level: alert.level,
        link: alert.link, module: 'SYSTEM', entityId: alert.key,
      });
      return targets.length;
    } catch (error) {
      this.logger.warn(`Không gửi được cảnh báo ${alert.key}: ${(error as Error).message}`);
      return 0;
    }
  }

  private async audience(permission: string): Promise<number[]> {
    const rows = await this.db.db
      .selectDistinct({ id: users.id })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
      .leftJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(and(eq(users.active, true), isNull(users.deletedAt), or(eq(roles.code, 'SUPER_ADMIN'), eq(permissions.code, permission))));
    return rows.map((row) => row.id);
  }
}
