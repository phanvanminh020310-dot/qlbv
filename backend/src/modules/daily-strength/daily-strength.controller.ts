import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit, CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { DailyStrengthService, type SaveEntryDto } from './daily-strength.service';

const ipOf = (req: Request): string =>
  String(req.headers['x-forwarded-for'] ?? req.ip ?? '').split(',')[0].trim();

@ApiTags('Báo cáo khoa — Tổng hợp quân số hằng ngày')
@ApiBearerAuth()
@Controller('daily-strength')
export class DailyStrengthController {
  constructor(private readonly service: DailyStrengthService) {}

  @Get('days/:date')
  @RequirePermissions(['daily-strength.entry.view', 'daily-strength.summary.view'], 'any')
  @ApiOperation({ summary: 'Bảng quân số một ngày (khoa mình hoặc toàn viện theo quyền)' })
  getDay(@Param('date') date: string, @CurrentUser() user: AccessContext) {
    return this.service.getDay(date, user);
  }

  @Get('history')
  @RequirePermissions(['daily-strength.entry.view', 'daily-strength.summary.view'], 'any')
  @ApiOperation({ summary: 'Lịch sử quân số theo khoảng ngày' })
  history(@Query('from') from: string, @Query('to') to: string, @CurrentUser() user: AccessContext) {
    return this.service.history(from, to, user);
  }

  @Get('departments/:id/staff')
  @RequirePermissions(['daily-strength.entry.view', 'daily-strength.entry.edit', 'daily-strength.summary.view', 'daily-strength.summary.edit'], 'any')
  @ApiOperation({ summary: 'Nhân viên của khoa để chọn vắng' })
  staff(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.staffOfDepartment(id, user);
  }

  @Get('days/:date/departments/:id/prefill')
  @RequirePermissions(['daily-strength.entry.view', 'daily-strength.entry.edit', 'daily-strength.summary.view', 'daily-strength.summary.edit'], 'any')
  @ApiOperation({ summary: 'Số ngày trước + biên chế thực tế để điền sẵn/cảnh báo lệch' })
  prefill(
    @Param('date') date: string,
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AccessContext,
  ) {
    return this.service.entryPrefill(date, id, user);
  }

  @Put('days/:date/departments/:id')
  @RequirePermissions(['daily-strength.entry.edit', 'daily-strength.summary.edit'], 'any')
  @Audit({ module: 'DAILY_STRENGTH', action: 'UPDATE', entity: 'daily_strength_entry', description: 'Lưu quân số hằng ngày' })
  @ApiOperation({ summary: 'Khoa lưu quân số theo loại + danh sách vắng (server tự tính tổng)' })
  save(
    @Param('date') date: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SaveEntryDto,
    @CurrentUser() user: AccessContext,
    @Req() req: Request,
  ) {
    return this.service.saveEntry(date, id, dto, user, ipOf(req));
  }

  @Post('days/:date/departments/:id/sign')
  @RequirePermissions('daily-strength.entry.sign')
  @Audit({ module: 'DAILY_STRENGTH', action: 'SIGN', entity: 'daily_strength_entry', description: 'Ký xác nhận quân số' })
  @ApiOperation({ summary: 'Ký xác nhận quân số của khoa' })
  sign(
    @Param('date') date: string,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { note?: string },
    @CurrentUser() user: AccessContext,
    @Req() req: Request,
  ) {
    return this.service.sign(date, id, body?.note ?? '', user, ipOf(req));
  }

  @Post('days/:date/unlock')
  @RequirePermissions('daily-strength.day.unlock')
  @Audit({ module: 'DAILY_STRENGTH', action: 'UNLOCK', entity: 'daily_strength_day', description: 'Mở khóa tạm quân số' })
  @ApiOperation({ summary: 'Điều phối/KHTH mở khóa tạm ngày đã qua cho khoa sửa' })
  unlock(
    @Param('date') date: string,
    @Body() body: { departmentId?: number | null; reason: string },
    @CurrentUser() user: AccessContext,
    @Req() req: Request,
  ) {
    return this.service.unlock(date, body?.departmentId ?? null, body?.reason ?? '', user, ipOf(req));
  }

  @Post('days/:date/confirm')
  @RequirePermissions('daily-strength.day.confirm')
  @Audit({ module: 'DAILY_STRENGTH', action: 'CONFIRM', entity: 'daily_strength_day', description: 'KHTH xác nhận tổng hợp quân số' })
  @ApiOperation({ summary: 'KHTH xác nhận tổng hợp quân số ngày' })
  confirm(@Param('date') date: string, @CurrentUser() user: AccessContext, @Req() req: Request) {
    return this.service.confirmDay(date, user, ipOf(req));
  }

  @Get('days/:date/export.xlsx')
  @RequirePermissions('daily-strength.export')
  @ApiOperation({ summary: 'Xuất Excel bảng tổng hợp quân số như sổ giấy' })
  async export(
    @Param('date') date: string,
    @CurrentUser() user: AccessContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.service.exportExcel(date, user);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${result.fileName}"`,
    });
    return new StreamableFile(result.buffer);
  }

  @Get('columns')
  @RequirePermissions(['daily-strength.config.manage', 'daily-strength.summary.view'], 'any')
  @ApiOperation({ summary: 'Cấu hình cột khoa hiển thị' })
  columns(@CurrentUser() user: AccessContext) {
    return this.service.getColumns(user);
  }

  @Put('columns')
  @RequirePermissions('daily-strength.config.manage')
  @Audit({ module: 'DAILY_STRENGTH', action: 'UPDATE', entity: 'daily_strength_column', description: 'Cấu hình cột quân số' })
  @ApiOperation({ summary: 'Lưu cấu hình cột khoa (nhãn, thứ tự, ẩn/hiện)' })
  saveColumns(
    @Body() body: { items: { departmentId: number; label: string; sortOrder: number; active: boolean }[] },
    @CurrentUser() user: AccessContext,
    @Req() req: Request,
  ) {
    return this.service.saveColumns(body?.items ?? [], user, ipOf(req));
  }

  @Get('absences')
  @RequirePermissions(['daily-strength.entry.view', 'daily-strength.summary.view'], 'any')
  @ApiOperation({ summary: 'Tra cứu vắng theo nhân viên và tháng' })
  absences(
    @Query('userId', ParseIntPipe) userId: number,
    @Query('month') month: string,
    @CurrentUser() user: AccessContext,
  ) {
    return this.service.absencesOfUser(userId, month, user);
  }
}
