import { Module } from '@nestjs/common';
import { AssetsModule } from '../assets/assets.module';
import { DutyModule } from '../duty/duty.module';
import { HsbaModule } from '../hsba/hsba.module';
import { DashboardController } from './dashboard.controller';
import { MyWorkService } from './my-work.service';

@Module({
  imports: [HsbaModule, DutyModule, AssetsModule],
  controllers: [DashboardController],
  providers: [MyWorkService],
})
export class DashboardModule {}
