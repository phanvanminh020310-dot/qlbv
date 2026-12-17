import { Module } from '@nestjs/common';
import { DailyStrengthController } from './daily-strength.controller';
import { DailyStrengthService } from './daily-strength.service';

@Module({
  controllers: [DailyStrengthController],
  providers: [DailyStrengthService],
  exports: [DailyStrengthService],
})
export class DailyStrengthModule {}
