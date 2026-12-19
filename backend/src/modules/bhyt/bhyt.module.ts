import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { BhytController } from './bhyt.controller';
import { BhytService } from './bhyt.service';

@Module({
  imports: [NotificationsModule],
  controllers: [BhytController],
  providers: [BhytService],
  exports: [BhytService],
})
export class BhytModule {}
