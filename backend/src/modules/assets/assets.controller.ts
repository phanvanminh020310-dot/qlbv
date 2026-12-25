import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { applyCopies } from '../printing/pdf-copies';
import { parseTemplateId } from '../printing/template-pick';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit, CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { AssetBooksService } from './asset-books.service';
import { AssetCatalogsService } from './asset-catalogs.service';
import { AssetDepreciationService } from './asset-depreciation.service';
import { AssetIoService } from './asset-io.service';
import { AssetLabelsService, type LabelRequest } from './asset-labels.service';
import { AssetTransactionsService, type TxListQuery } from './asset-transactions.service';
import { AssetVoucherService } from './asset-voucher.service';
import { AssetsService, type AssetListQuery } from './assets.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const fileHeaders = (res: Response, mime: string, fileName: string) =>
  res.set({ 'Content-Type': mime, 'Content-Disposition': `attachment; filename="${encodeURIComponent(fileName)}"` });
const bool = (v: unknown) => v === true || v === 'true' || v === '1';

/* ================================================================== Danh mục */
@ApiTags('Tài sản — danh mục')
@ApiBearerAuth()
@Controller('asset-catalogs')
export class AssetCatalogsController {
  constructor(private readonly service: AssetCatalogsService) {}

  @Get('meta')
  @RequirePermissions(['asset.view', 'asset.catalog.view'], 'any')
  meta() {
    return this.service.meta();
  }

  @Get(':kind')
  @RequirePermissions(['asset.view', 'asset.catalog.view'], 'any')
  @ApiOperation({ summary: 'Danh mục: categories | locations | suppliers | models | funding (lọc ?bookId= gồm cả mục dùng chung)' })
  list(@Param('kind') kind: string, @Query('activeOnly') activeOnly?: string, @Query('bookId') bookId?: string) {
    return this.service.list(kind, { activeOnly: bool(activeOnly), bookId: Number(bookId) || undefined });
  }

  @Post(':kind')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'CREATE', entity: 'asset_catalog', description: 'Thêm danh mục tài sản' })
  create(@Param('kind') kind: string, @Body() body: Record<string, unknown>) {
    return this.service.create(kind, body);
  }

  @Put(':kind/:id')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset_catalog', description: 'Sửa danh mục tài sản' })
  update(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.update(kind, id, body);
  }

  @Delete(':kind/:id')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'DELETE', entity: 'asset_catalog', description: 'Xoá danh mục tài sản' })
  remove(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) {
    return this.service.remove(kind, id);
  }
}

/* ================================================================== Sổ quản lý */
@ApiTags('Tài sản — sổ quản lý')
@ApiBearerAuth()
@Controller('asset-books')
export class AssetBooksController {
  constructor(
    private readonly service: AssetBooksService,
    private readonly assets: AssetsService,
  ) {}

  @Get('meta')
  @RequirePermissions(['asset.view', 'asset.catalog.view'], 'any')
  meta() {
    return this.service.meta();
  }

  @Get()
  @RequirePermissions(['asset.view', 'asset.catalog.view'], 'any')
  @ApiOperation({ summary: 'Các sổ quản lý tài sản (CNTT, Dược – TBYT, chung…) kèm trường riêng, thành viên, quyền của tôi' })
  list(@Query('activeOnly') activeOnly: string | undefined, @CurrentUser() user: AccessContext) {
    return this.service.list(user, bool(activeOnly));
  }

  @Post()
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'CREATE', entity: 'asset_book', description: 'Thêm sổ quản lý tài sản' })
  create(@Body() body: Record<string, unknown>) {
    return this.service.create(body);
  }

  @Put(':id')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset_book', description: 'Sửa sổ quản lý tài sản' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'DELETE', entity: 'asset_book', description: 'Xoá sổ quản lý tài sản' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }

  @Post(':id/recode-legacy')
  @RequirePermissions('asset.catalog.manage')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset', description: 'Chuẩn hoá mã tài sản kiểu cũ (DS-…) theo sổ' })
  recode(@Param('id', ParseIntPipe) id: number, @Query('dryRun') dryRun: string, @CurrentUser() user: AccessContext) {
    return this.service.recodeLegacy(id, dryRun !== 'false', user, (tx, b, c, n) => this.assets.nextCode(tx, b, c, n));
  }
}

/* ================================================================== Tài sản */
@ApiTags('Tài sản')
@ApiBearerAuth()
@Controller('assets')
export class AssetsController {
  constructor(
    private readonly service: AssetsService,
    private readonly io: AssetIoService,
    private readonly labels: AssetLabelsService,
  ) {}

  @Get()
  @RequirePermissions('asset.view')
  @ApiOperation({ summary: 'Danh sách tài sản (lọc sâu, phân trang, kèm tổng giá trị)' })
  list(@Query() query: AssetListQuery, @CurrentUser() user: AccessContext) {
    return this.service.list({ ...query, all: bool(query.all), includeDeleted: false }, user);
  }

  @Get('filter-values')
  @RequirePermissions('asset.view')
  @ApiOperation({ summary: 'Giá trị phân biệt cho popup lọc cột Excel (scope sổ/khoa như danh sách)' })
  filterValues(@Query() query: any, @CurrentUser() user: AccessContext) {
    return this.service.filterValues(query, user);
  }

  @Get('dashboard')
  @RequirePermissions(['asset.dashboard', 'asset.view'], 'any')
  @ApiOperation({ summary: 'Tổng quan tài sản: giá trị, cơ cấu, cảnh báo kiểm định/bảo dưỡng' })
  dashboard(@Query() query: AssetListQuery, @CurrentUser() user: AccessContext) {
    return this.service.dashboard(user, query);
  }

  @Get('options')
  @RequirePermissions('asset.view')
  options(@CurrentUser() user: AccessContext) {
    return this.service.options(user);
  }

  @Get('export')
  @RequirePermissions('asset.export')
  @Audit({ module: 'ASSET', action: 'EXPORT', entity: 'asset', description: 'Xuất danh sách tài sản' })
  async export(@Query() query: AssetListQuery, @CurrentUser() user: AccessContext, @Res({ passthrough: true }) res: Response) {
    const r = await this.io.export(query, user);
    fileHeaders(res, XLSX, r.fileName);
    return new StreamableFile(r.buffer);
  }

  @Get('import/template')
  @RequirePermissions('asset.import')
  async importTemplate(@Query('book') book: string | undefined, @Res({ passthrough: true }) res: Response) {
    const r = await this.io.template(book);
    fileHeaders(res, XLSX, r.fileName);
    return new StreamableFile(r.buffer);
  }

  /** Gửi nội dung tệp thô (application/octet-stream), tên tệp ở ?name= */
  @Post('import')
  @RequirePermissions('asset.import')
  @Audit({ module: 'ASSET', action: 'IMPORT', entity: 'asset', description: 'Nhập tài sản từ tệp' })
  async import(
    @Req() req: Request,
    @Query('name') name: string,
    @Query('dryRun') dryRun: string,
    @Query('updateExisting') updateExisting: string,
    @Query('book') book: string | undefined,
    @CurrentUser() user: AccessContext,
  ) {
    const buf = await this.io.readUpload(req);
    return this.io.import(buf, name, { dryRun: bool(dryRun), updateExisting: bool(updateExisting), book }, user);
  }

  @Get('lookup/:code')
  @RequirePermissions('asset.view')
  @ApiOperation({ summary: 'Tra cứu theo mã tài sản / mã vạch / serial (quét mã)' })
  lookup(@Param('code') code: string, @CurrentUser() user: AccessContext) {
    return this.service.lookup(decodeURIComponent(code), user);
  }

  @Get('labels/templates')
  @RequirePermissions('asset.label.print')
  labelTemplates() {
    return this.labels.templates();
  }

  @Post('labels')
  @HttpCode(200)
  @RequirePermissions('asset.label.print')
  @Audit({ module: 'ASSET', action: 'EXPORT', entity: 'asset_label', description: 'In tem tài sản' })
  async printLabels(@Body() body: LabelRequest, @CurrentUser() user: AccessContext, @Res({ passthrough: true }) res: Response) {
    const r = await this.labels.render(body, user);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${r.fileName}"`, 'X-Label-Count': String(r.count) });
    return new StreamableFile(r.buffer);
  }

  @Get(':id')
  @RequirePermissions('asset.view')
  detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.detail(id, user);
  }

  @Post()
  @RequirePermissions('asset.create')
  @Audit({ module: 'ASSET', action: 'CREATE', entity: 'asset', description: 'Thêm tài sản' })
  create(@Body() body: Record<string, unknown>, @CurrentUser() user: AccessContext) {
    return this.service.create(body, user);
  }

  @Put(':id')
  @RequirePermissions('asset.update')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset', description: 'Sửa hồ sơ tài sản' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @CurrentUser() user: AccessContext) {
    return this.service.update(id, body, user);
  }

  @Delete(':id')
  @RequirePermissions('asset.delete')
  @Audit({ module: 'ASSET', action: 'DELETE', entity: 'asset', description: 'Xoá tài sản' })
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext, @Query('confirmInventory') confirmInventory?: string) {
    return this.service.remove(id, user, confirmInventory === '1' || confirmInventory === 'true');
  }
}

/* ================================================================== Chứng từ */
@ApiTags('Tài sản — chứng từ nghiệp vụ')
@ApiBearerAuth()
@Controller('asset-transactions')
export class AssetTransactionsController {
  constructor(
    private readonly service: AssetTransactionsService,
    private readonly voucher: AssetVoucherService,
  ) {}

  @Get('meta')
  @RequirePermissions(['asset.view', 'asset.transaction.view'], 'any')
  meta() {
    return this.service.meta();
  }

  @Get()
  @RequirePermissions('asset.transaction.view')
  list(@Query() query: TxListQuery, @CurrentUser() user: AccessContext) {
    return this.service.list(query, user);
  }

  @Get(':id/print')
  @RequirePermissions('asset.transaction.view')
  @ApiOperation({ summary: 'In biên bản chứng từ (PDF) theo mẫu BIEN_BAN_TAI_SAN' })
  async print(@Param('id', ParseIntPipe) id: number, @Query() q: { templateId?: string; copies?: string }, @CurrentUser() user: AccessContext, @Res({ passthrough: true }) res: Response) {
    const r = await this.voucher.render(id, user, { templateId: parseTemplateId(q.templateId) });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${encodeURIComponent(r.fileName)}"` });
    return new StreamableFile(await applyCopies(r.buffer, q.copies));
  }

  @Get(':id')
  @RequirePermissions('asset.transaction.view')
  detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.detail(id, user);
  }

  @Post()
  @RequirePermissions('asset.transaction.create')
  @Audit({ module: 'ASSET', action: 'CREATE', entity: 'asset_transaction', description: 'Lập chứng từ tài sản' })
  create(@Body() body: Record<string, unknown>, @CurrentUser() user: AccessContext) {
    return this.service.create(body, user);
  }

  @Put(':id')
  @RequirePermissions(['asset.transaction.create', 'asset.transaction.approve'], 'any')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset_transaction', description: 'Sửa chứng từ tài sản' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @CurrentUser() user: AccessContext) {
    return this.service.update(id, body, user);
  }

  @Post(':id/submit')
  @RequirePermissions(['asset.transaction.create', 'asset.transaction.approve'], 'any')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset_transaction', description: 'Gửi duyệt chứng từ tài sản' })
  submit(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.submit(id, user);
  }

  @Post(':id/approve')
  @RequirePermissions('asset.transaction.approve')
  @Audit({ module: 'ASSET', action: 'SIGN', entity: 'asset_transaction', description: 'Duyệt chứng từ tài sản' })
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.approve(id, user);
  }

  @Post(':id/reject')
  @RequirePermissions('asset.transaction.approve')
  @Audit({ module: 'ASSET', action: 'RETURN', entity: 'asset_transaction', description: 'Từ chối chứng từ tài sản' })
  reject(@Param('id', ParseIntPipe) id: number, @Body('reason') reason: string, @CurrentUser() user: AccessContext) {
    return this.service.reject(id, reason, user);
  }

  @Post(':id/cancel')
  @RequirePermissions(['asset.transaction.create', 'asset.transaction.approve'], 'any')
  @Audit({ module: 'ASSET', action: 'CANCEL', entity: 'asset_transaction', description: 'Huỷ chứng từ tài sản' })
  cancel(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.cancel(id, user);
  }

  /** Huỷ chứng từ ĐÃ DUYỆT (hoàn tác nghiệp vụ đã áp dụng) — cần quyền duyệt chứng từ */
  @Post(':id/cancel-approved')
  @RequirePermissions('asset.transaction.approve')
  @Audit({ module: 'ASSET', action: 'CANCEL', entity: 'asset_transaction', description: 'Huỷ chứng từ tài sản đã duyệt (hoàn tác)' })
  cancelApproved(@Param('id', ParseIntPipe) id: number, @Body() body: { reason?: string }, @CurrentUser() user: AccessContext) {
    return this.service.cancelApproved(id, user, body?.reason ?? '');
  }
}

/* ================================================================== Khấu hao */
@ApiTags('Tài sản — khấu hao / hao mòn')
@ApiBearerAuth()
@Controller('asset-depreciation')
export class AssetDepreciationController {
  constructor(private readonly service: AssetDepreciationService) {}

  @Get('suggest')
  @RequirePermissions('asset.depreciation.view')
  suggest() {
    return this.service.suggest();
  }

  @Get('preview')
  @RequirePermissions('asset.depreciation.view')
  preview(@Query('period') period: string, @Query('bookId') bookId?: string) {
    return this.service.preview(String(period ?? ''), Number(bookId) || null);
  }

  @Get('policies')
  @RequirePermissions('asset.depreciation.view')
  policies() {
    return this.service.policies();
  }

  @Post('policies')
  @RequirePermissions('asset.depreciation.run')
  @Audit({ module: 'ASSET', action: 'CREATE', entity: 'asset_depreciation_policy', description: 'Thêm quy định hao mòn' })
  createPolicy(@Body() body: Record<string, unknown>) {
    return this.service.savePolicy(null, body ?? {});
  }

  @Put('policies/:id')
  @RequirePermissions('asset.depreciation.run')
  @Audit({ module: 'ASSET', action: 'UPDATE', entity: 'asset_depreciation_policy', description: 'Sửa quy định hao mòn' })
  updatePolicy(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.service.savePolicy(id, body ?? {});
  }

  @Delete('policies/:id')
  @RequirePermissions('asset.depreciation.run')
  @Audit({ module: 'ASSET', action: 'DELETE', entity: 'asset_depreciation_policy', description: 'Xoá quy định hao mòn' })
  removePolicy(@Param('id', ParseIntPipe) id: number) {
    return this.service.removePolicy(id);
  }

  @Get('runs')
  @RequirePermissions('asset.depreciation.view')
  runs() {
    return this.service.runs();
  }

  @Get('runs/:id')
  @RequirePermissions('asset.depreciation.view')
  run(@Param('id', ParseIntPipe) id: number) {
    return this.service.runDetail(id);
  }

  @Get('runs/:id/export')
  @RequirePermissions('asset.depreciation.view')
  async exportRun(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response) {
    const r = await this.service.exportRun(id);
    fileHeaders(res, XLSX, r.fileName);
    return new StreamableFile(r.buffer);
  }

  @Post('runs')
  @RequirePermissions('asset.depreciation.run')
  @Audit({ module: 'ASSET', action: 'RUN', entity: 'asset_depreciation', description: 'Chốt kỳ khấu hao / hao mòn' })
  create(@Body() body: { period: string; note?: string; bookId?: number | null }, @CurrentUser() user: AccessContext) {
    return this.service.run(String(body?.period ?? ''), String(body?.note ?? ''), user, Number(body?.bookId) || null);
  }

  @Post('runs/:id/cancel')
  @RequirePermissions('asset.depreciation.run')
  @Audit({ module: 'ASSET', action: 'CANCEL', entity: 'asset_depreciation', description: 'Huỷ kỳ khấu hao / hao mòn' })
  cancel(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AccessContext) {
    return this.service.cancel(id, user);
  }
}
