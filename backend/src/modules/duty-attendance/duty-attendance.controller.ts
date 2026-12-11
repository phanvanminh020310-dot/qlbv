import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { applyCopies, parseCopies } from '../printing/pdf-copies';
import { Audit, CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import {
  AttendanceCodeDto,
  AttendanceCodeGroupDto,
  AttendanceColumnDto,
  AttendanceColumnGroupDto,
  DuplicateAttendanceColumnGroupDto,
  AttendanceHolidayDto,
  AttendanceMonthQueryDto,
  AttendanceWorkdayOverrideDto,
  NationalHolidayPlanDto,
  NationalHolidayPlanQueryDto,
  AttendanceSectionDto,
  AttendanceValidationDto,
  SaveAttendanceEntriesDto,
  SaveAttendanceManualValuesDto,
} from './duty-attendance.dto';
import { DutyAttendanceService } from './duty-attendance.service';

@ApiTags('Bảng chấm công trực và chấm công khác')
@ApiBearerAuth()
@Controller('duty-attendance')
export class DutyAttendanceController {
  constructor(private readonly service: DutyAttendanceService) {}

  @Get('departments') @RequirePermissions('duty-attendance.view')
  @ApiOperation({ summary: 'Khoa/phòng được phép xem bảng chấm công; vai trò phạm vi Toàn viện được chọn mọi khoa' })
  departments(@CurrentUser() user: AccessContext) { return this.service.availableDepartments(user); }

  @Get('month') @RequirePermissions('duty-attendance.view')
  @ApiOperation({ summary: 'Bảng chấm công tháng; vai trò phạm vi Toàn viện có thể chọn khoa' })
  month(@CurrentUser() user: AccessContext, @Query() q: AttendanceMonthQueryDto) { return this.service.month(user, q); }

  @Put('entries') @RequirePermissions('duty-attendance.update')
  @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_entries', description: 'Cập nhật ký hiệu chấm công theo ngày' })
  save(@CurrentUser() user: AccessContext, @Body() dto: SaveAttendanceEntriesDto) { return this.service.save(user, dto); }

  @Put('manual-values') @RequirePermissions('duty-attendance.update')
  @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_manual_values', description: 'Cập nhật số liệu tự nhập của bảng chấm công tháng' })
  saveManualValues(@CurrentUser() user: AccessContext, @Body() dto: SaveAttendanceManualValuesDto) { return this.service.saveManualValues(user, dto); }

  @Get('export/:format') @RequirePermissions('duty-attendance.export')
  @Audit({ module: 'DUTY_ATTENDANCE', action: 'EXPORT', entity: 'duty_attendance_entries', description: 'Xuất bảng chấm công tháng' })
  async export(@CurrentUser() user: AccessContext, @Param('format') format: string, @Query() q: AttendanceMonthQueryDto, @Query('copies') copies?: string) {
    if ((q.startDay === undefined) !== (q.endDay === undefined)) throw new BadRequestException('Cần chọn cả ngày bắt đầu và ngày kết thúc');
    const dayRange = q.startDay !== undefined && q.endDay !== undefined ? { startDay: q.startDay, endDay: q.endDay } : undefined;
    const result = format === 'xlsx' ? await this.service.exportExcel(user, q.month, q.departmentId, q.departmentIds, q.includeDailyNotes ?? false, dayRange) : format === 'docx' ? await this.service.exportWord(user, q.month, q.departmentId, q.departmentIds, dayRange) : format === 'pdf' ? await this.service.exportPdf(user, q.month, q.departmentId, q.departmentIds, dayRange) : null;
    if (!result) throw new Error('Định dạng xuất không hỗ trợ');
    if (format === 'pdf' && parseCopies(copies) > 1) result.buffer = await applyCopies(result.buffer, copies);
    return new StreamableFile(result.buffer, { type: result.mime, disposition: `attachment; filename="${encodeURIComponent(result.fileName)}"`, length: result.buffer.length });
  }

  @Get('code-groups') @RequirePermissions('duty-attendance.catalog.manage') codeGroups() { return this.service.codeGroups(); }
  @Post('code-groups') @RequirePermissions('duty-attendance.catalog.manage') createCodeGroup(@Body() dto: AttendanceCodeGroupDto) { return this.service.createCodeGroup(dto); }
  @Put('code-groups/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_code_groups', description: 'Sửa nhóm ký hiệu chấm công' })
  updateCodeGroup(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceCodeGroupDto) { return this.service.updateCodeGroup(id, dto); }
  @Delete('code-groups/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_code_groups', description: 'Xóa nhóm ký hiệu chưa được sử dụng' })
  deleteCodeGroup(@Param('id', ParseIntPipe) id: number) { return this.service.deleteCodeGroup(id); }

  @Get('codes') @RequirePermissions('duty-attendance.view') codes() { return this.service.codes(); }
  @Post('codes') @RequirePermissions('duty-attendance.catalog.manage') createCode(@Body() dto: AttendanceCodeDto) { return this.service.createCode(dto); }
  @Put('codes/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_codes', description: 'Sửa ký hiệu chấm công' })
  updateCode(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceCodeDto) { return this.service.updateCode(id, dto); }
  @Delete('codes/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_codes', description: 'Xóa ký hiệu chấm công chưa phát sinh dữ liệu' })
  deleteCode(@Param('id', ParseIntPipe) id: number) { return this.service.deleteCode(id); }

  @Get('layout') @RequirePermissions('duty-attendance.catalog.manage') layout() { return this.service.layout(); }
  @Post('sections') @RequirePermissions('duty-attendance.catalog.manage') createSection(@Body() dto: AttendanceSectionDto) { return this.service.createSection(dto); }
  @Put('sections/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_sections', description: 'Sửa phần hiển thị bảng chấm công' })
  updateSection(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceSectionDto) { return this.service.updateSection(id, dto); }
  @Delete('sections/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_sections', description: 'Xóa phần tự khai báo của bảng chấm công' })
  deleteSection(@Param('id', ParseIntPipe) id: number) { return this.service.deleteSection(id); }

  @Post('columns') @RequirePermissions('duty-attendance.catalog.manage') createColumn(@Body() dto: AttendanceColumnDto) { return this.service.createColumn(dto); }
  @Put('columns/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_columns', description: 'Sửa cột báo cáo bảng chấm công' })
  updateColumn(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceColumnDto) { return this.service.updateColumn(id, dto); }
  @Delete('columns/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_columns', description: 'Xóa cột tự khai báo khi chưa có số liệu lịch sử' })
  deleteColumn(@Param('id', ParseIntPipe) id: number) { return this.service.deleteColumn(id); }

  @Post('column-groups') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'CREATE', entity: 'duty_attendance_column_groups', description: 'Thêm nhóm tiêu đề cột bảng chấm công' })
  createColumnGroup(@Body() dto: AttendanceColumnGroupDto) { return this.service.createColumnGroup(dto); }
  @Put('column-groups/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_column_groups', description: 'Sửa nhóm tiêu đề cột bảng chấm công' })
  updateColumnGroup(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceColumnGroupDto) { return this.service.updateColumnGroup(id, dto); }
  @Delete('column-groups/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_column_groups', description: 'Xóa nhóm tiêu đề cột (cột được giữ nguyên)' })
  deleteColumnGroup(@Param('id', ParseIntPipe) id: number) { return this.service.deleteColumnGroup(id); }
  @Post('column-groups/:id/duplicate') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'CREATE', entity: 'duty_attendance_column_groups', description: 'Nhân bản nhóm tiêu đề cột cùng các cột con' })
  duplicateColumnGroup(@Param('id', ParseIntPipe) id: number, @Body() dto: DuplicateAttendanceColumnGroupDto) { return this.service.duplicateColumnGroup(id, dto); }

  @Post('validations') @RequirePermissions('duty-attendance.catalog.manage') createValidation(@Body() dto: AttendanceValidationDto) { return this.service.createValidation(dto); }
  @Put('validations/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_validations', description: 'Sửa ràng buộc cột tự nhập bảng chấm công' })
  updateValidation(@Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceValidationDto) { return this.service.updateValidation(id, dto); }
  @Delete('validations/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_validations', description: 'Xóa ràng buộc cột tự nhập bảng chấm công' })
  deleteValidation(@Param('id', ParseIntPipe) id: number) { return this.service.deleteValidation(id); }

  @Get('holidays') @RequirePermissions('duty-attendance.view') holidays(@Query() q: AttendanceMonthQueryDto) { return this.service.holidays(q); }
  @Get('workday-overrides') @RequirePermissions('duty-attendance.view') workdayOverrides(@Query() q: AttendanceMonthQueryDto) { return this.service.workdayOverrides(q); }
  @Get('holidays/national-plan') @RequirePermissions('duty-attendance.catalog.manage') nationalHolidayPlan(@Query() q: NationalHolidayPlanQueryDto) { return this.service.nationalHolidayPlan(q.year); }
  @Post('holidays/national-plan/preview') @RequirePermissions('duty-attendance.catalog.manage') previewNationalHolidayPlan(@Body() dto: NationalHolidayPlanDto) { return this.service.previewNationalHolidayPlan(dto); }
  @Put('holidays/national-plan') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_national_holiday_plans', description: 'Lưu phương án ngày nghỉ lễ Nhà nước theo năm' })
  saveNationalHolidayPlan(@CurrentUser() user: AccessContext, @Body() dto: NationalHolidayPlanDto) { return this.service.saveNationalHolidayPlan(user, dto); }
  @Post('holidays/national-plan/apply') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_holidays', description: 'Áp dụng lịch ngày nghỉ lễ Nhà nước đã rà soát' })
  applyNationalHolidayPlan(@CurrentUser() user: AccessContext, @Body() dto: NationalHolidayPlanDto) { return this.service.applyNationalHolidayPlan(user, dto); }
  @Post('holidays') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_holidays', description: 'Khai báo ngày nghỉ/lễ của bệnh viện' })
  saveHoliday(@CurrentUser() user: AccessContext, @Body() dto: AttendanceHolidayDto) { return this.service.saveHoliday(user, dto); }
  @Put('holidays/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_holidays', description: 'Sửa ngày nghỉ/lễ riêng của bệnh viện' })
  updateHoliday(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceHolidayDto) { return this.service.updateHoliday(user, id, dto); }
  @Delete('holidays/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_holidays', description: 'Xóa ngày nghỉ/lễ đã khai báo' })
  deleteHoliday(@Param('id', ParseIntPipe) id: number) { return this.service.deleteHoliday(id); }
  @Post('workday-overrides') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_workday_overrides', description: 'Khai báo ngày làm việc hoán đổi của bệnh viện' })
  saveWorkdayOverride(@CurrentUser() user: AccessContext, @Body() dto: AttendanceWorkdayOverrideDto) { return this.service.saveWorkdayOverride(user, dto); }
  @Put('workday-overrides/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'UPDATE', entity: 'duty_attendance_workday_overrides', description: 'Sửa ngày làm việc hoán đổi riêng của bệnh viện' })
  updateWorkdayOverride(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: AttendanceWorkdayOverrideDto) { return this.service.updateWorkdayOverride(user, id, dto); }
  @Delete('workday-overrides/:id') @RequirePermissions('duty-attendance.catalog.manage') @Audit({ module: 'DUTY_ATTENDANCE', action: 'DELETE', entity: 'duty_attendance_workday_overrides', description: 'Xóa ngày làm việc hoán đổi' })
  deleteWorkdayOverride(@Param('id', ParseIntPipe) id: number) { return this.service.deleteWorkdayOverride(id); }
}
