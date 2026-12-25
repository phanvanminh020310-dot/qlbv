import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { SettingsModule } from '../settings/settings.module';
import { SchedulerController } from './scheduler.controller';
import { SchedulerService } from './scheduler.service';
import { SystemAlertsService } from './system-alerts.service';

@Module({
  imports: [SettingsModule, NotificationsModule],
  controllers: [SchedulerController],
  providers: [SchedulerService, SystemAlertsService],
  exports: [SchedulerService, SystemAlertsService],
})
export class SchedulerModule {}
