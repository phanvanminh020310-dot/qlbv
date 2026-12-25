import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Audit, CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { BhytService } from './bhyt.service';

const VIEW_ANY = ['bhyt.view', 'bhyt.manage', 'bhyt.doctor', 'bhyt.assign', 'bhyt.reconcile'];

@ApiTags('Phân hệ BHYT')
@ApiBearerAuth()
@Controller('bhyt')
export class BhytController {
  constructor(private readonly service: BhytService) {}

  @Get('sessions') @RequirePermissions(VIEW_ANY, 'any')
  listSessions(@CurrentUser() user: AccessContext, @Query() q: any) { return this.service.listSessions(user, q); }

  @Get('sessions/filter-values') @RequirePermissions(VIEW_ANY, 'any')
  sessionFilterValues(@CurrentUser() user: AccessContext, @Query() q: any) { return this.service.sessionFilterValues(user, q); }

  @Post('sessions') @RequirePermissions('bhyt.manage')
  @Audit({ module: 'BHYT', action: 'CREATE', entity: 'bhyt_session', description: 'Tạo phiên làm việc BHYT' })
  createSession(@CurrentUser() user: AccessContext, @Body() dto: any) {
    return this.service.createSession(user, dto);
  }

  @Put('sessions/:id') @RequirePermissions('bhyt.manage')
  @Audit({ module: 'BHYT', action: 'UPDATE', entity: 'bhyt_session', description: 'Sửa phiên làm việc BHYT' })
  updateSession(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: any) {
    return this.service.updateSession(user, id, dto);
  }

  @Delete('sessions/:id') @RequirePermissions('bhyt.manage')
  @Audit({ module: 'BHYT', action: 'DELETE', entity: 'bhyt_session', description: 'Xoá phiên làm việc BHYT (chỉ khi mọi ca đang xử lý)' })
  deleteSession(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number) {
    return this.service.deleteSession(user, id);
  }

  @Get('import-config') @RequirePermissions(VIEW_ANY, 'any')
  getImportConfig(@CurrentUser() user: AccessContext) { return this.service.getImportConfig(user); }

  @Put('import-config') @RequirePermissions(['bhyt.manage', 'bhyt.assign'], 'any')
  @Audit({ module: 'BHYT', action: 'UPDATE', entity: 'bhyt_import_config', description: 'Lưu cấu hình nhập Excel BHYT' })
  saveImportConfig(@CurrentUser() user: AccessContext, @Body() dto: any) {
    return this.service.saveImportConfig(user, dto);
  }

  @Post('import/inspect') @RequirePermissions('bhyt.manage')
  inspect(@CurrentUser() user: AccessContext, @Body() dto: any) { return this.service.inspectExcel(user, dto); }

  @Post('import/preview') @RequirePermissions('bhyt.manage')
  preview(@CurrentUser() user: AccessContext, @Body() dto: any) { return this.service.previewImport(user, dto); }

  @Post('import/apply') @RequirePermissions('bhyt.manage')
  @Audit({ module: 'BHYT', action: 'IMPORT', entity: 'bhyt_session', description: 'Nhập Excel cảnh báo BHYT vào phiên' })
  importApply(@CurrentUser() user: AccessContext, @Body() dto: any) { return this.service.importExcel(user, dto); }

  @Get('cases') @RequirePermissions(VIEW_ANY, 'any')
  listCases(@CurrentUser() user: AccessContext, @Query() q: any) { return this.service.listCases(user, q); }

  @Get('cases/filter-values') @RequirePermissions(VIEW_ANY, 'any')
  caseFilterValues(@CurrentUser() user: AccessContext, @Query() q: any) { return this.service.caseFilterValues(user, q); }

  @Get('stats') @RequirePermissions(VIEW_ANY, 'any')
  stats(@CurrentUser() user: AccessContext, @Query() q: any) { return this.service.stats(user, q); }

  @Get('assignees') @RequirePermissions(['bhyt.assign', 'bhyt.manage'], 'any')
  assignees(@CurrentUser() user: AccessContext) { return this.service.assignees(user); }

  @Get('cases/:id') @RequirePermissions(VIEW_ANY, 'any')
  caseDetail(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number) {
    return this.service.caseDetail(user, id);
  }

  @Post('cases/:id/assign') @RequirePermissions(['bhyt.assign', 'bhyt.manage'], 'any')
  @Audit({ module: 'BHYT', action: 'UPDATE', entity: 'bhyt_case', description: 'Gán nhân viên xử lý ca BHYT' })
  assign(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: any) {
    return this.service.assignCase(user, id, dto);
  }

  @Post('cases/:id/transition') @RequirePermissions(VIEW_ANY, 'any')
  @Audit({ module: 'BHYT', action: 'UPDATE', entity: 'bhyt_case', description: 'Chuyển trạng thái / hoàn lùi ca BHYT' })
  transition(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: any) {
    return this.service.transition(user, id, dto);
  }

  @Patch('cases/:id/note') @RequirePermissions(VIEW_ANY, 'any')
  @Audit({ module: 'BHYT', action: 'UPDATE', entity: 'bhyt_case', description: 'Ghi chú ca BHYT' })
  note(@CurrentUser() user: AccessContext, @Param('id', ParseIntPipe) id: number, @Body() dto: any) {
    return this.service.updateNote(user, id, dto);
  }
}
