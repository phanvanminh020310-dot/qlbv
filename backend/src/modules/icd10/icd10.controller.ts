import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import * as ExcelJS from 'exceljs';
import { Audit, AuthenticatedOnly, RequirePermissions } from '../../common/decorators';
import { Icd10Service } from './icd10.service';

@ApiTags('Danh mục BHYT — Mã ICD10')
@ApiBearerAuth()
@Controller('icd10-codes')
export class Icd10Controller {
  constructor(private readonly service: Icd10Service) {}
  @Get() @RequirePermissions('bhyt.icd10.view')
  list(@Query() q: any) { return this.service.list(q); }
  @Get('filter-values') @RequirePermissions('bhyt.icd10.view')
  filterValues(@Query() q: any) { return this.service.filterValues(q); }
  @Get('chapters') @RequirePermissions('bhyt.icd10.view')
  chapters() { return this.service.chapters(); }
  @AuthenticatedOnly() @Get('search')
  search(@Query('q') q = '', @Query('limit') limit = '20') { return this.service.search(q, Number(limit)); }
  @AuthenticatedOnly() @Post('lookup-batch')
  lookupBatch(@Body() dto: any) { return this.service.lookupBatch(dto.codes ?? []); }
  @AuthenticatedOnly() @Get('lookup/:code')
  lookup(@Param('code') code: string) { return this.service.lookup(code); }
  @Get('export') @RequirePermissions('bhyt.icd10.export')
  async export(@Query() q: any, @Res() res: Response) {
    const rows = await this.service.exportRows(q);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Ma ICD10');
    ws.columns = [{ header: 'Mã ICD10', key: 'code', width: 16 }, { header: 'Tên bệnh', key: 'name', width: 90 },
      { header: 'Chương', key: 'chapter', width: 10 }, { header: 'Tên chương', key: 'chapterName', width: 50 },
      { header: 'Đang dùng', key: 'active', width: 12 }];
    rows.forEach((r) => ws.addRow({ ...r, active: r.active ? 'Có' : 'Không' }));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="danh-muc-icd10.xlsx"');
    await wb.xlsx.write(res); res.end();
  }
  @Get(':id') @RequirePermissions('bhyt.icd10.view')
  detail(@Param('id', ParseIntPipe) id: number) { return this.service.detail(id); }
  @Post('import/preview') @RequirePermissions('bhyt.icd10.manage')
  importPreview(@Body() dto: any) { return this.service.importPreview(dto.rows ?? []); }
  @Post('import/apply') @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'IMPORT', entity: 'icd10_code', description: 'Nhập danh mục ICD10 từ file' })
  importApply(@Body() dto: any) { return this.service.importApply(dto.rows ?? []); }
  @Patch(':id/status') @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'icd10_code', description: 'Cập nhật trạng thái mã ICD10' })
  setStatus(@Param('id', ParseIntPipe) id: number, @Body() dto: any) { return this.service.setStatus(id, !!dto.active); }
  @Delete(':id/permanent') @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'DELETE', entity: 'icd10_code', description: 'Xóa hẳn mã ICD10' })
  removePermanent(@Param('id', ParseIntPipe) id: number) { return this.service.removePermanent(id); }
  @Post() @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'CREATE', entity: 'icd10_code', description: 'Thêm mã ICD10' })
  create(@Body() dto: any) { return this.service.create(dto); }
  @Put(':id') @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'icd10_code', description: 'Sửa mã ICD10' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: any) { return this.service.update(id, dto); }
  @Delete(':id') @RequirePermissions('bhyt.icd10.manage')
  @Audit({ module: 'ADMIN', action: 'DELETE', entity: 'icd10_code', description: 'Ngừng dùng mã ICD10' })
  remove(@Param('id', ParseIntPipe) id: number) { return this.service.remove(id); }
}
