import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { StaffLearningModule } from '../staff-learning/staff-learning.module';
import { DutySchedulePrintService } from './duty-schedule-print.service';
import { DutyCatalogController } from './duty-catalog.controller';
import { DutyCatalogService } from './duty-catalog.service';
import { DutyCoreService } from './duty-core.service';
import { DutyRequestController } from './duty-request.controller';
import { DutyRequestService } from './duty-request.service';
import { DutyController } from './duty.controller';
import { DutyService } from './duty.service';
import { DutyAbsenceService } from './duty-absence.service';
import { DutyAbsenceController } from './duty-absence.controller';

@Module({
  imports: [NotificationsModule, StaffLearningModule],
  controllers: [DutyController, DutyRequestController, DutyCatalogController, DutyAbsenceController],
  providers: [DutyCoreService, DutyService, DutyRequestService, DutyCatalogService, DutyAbsenceService, DutySchedulePrintService],
  exports: [DutyService, DutyRequestService],
})
export class DutyModule {}
