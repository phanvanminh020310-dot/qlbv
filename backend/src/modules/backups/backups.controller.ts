import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Audit, ClientInfo, CurrentUser, RequirePermissions } from '../../common/decorators';
import type { AccessContext, ClientMeta } from '../../common/types/access-context';
import { BackupsService } from './backups.service';

@ApiTags('Sao lưu & phục hồi')
@ApiBearerAuth()
@Controller('backups')
export class BackupsController {
  constructor(private readonly service: BackupsService) {}

  @Get()
  @RequirePermissions('backup.view')
  @ApiOperation({ summary: 'Danh sách tệp sao lưu trong thư mục sao lưu' })
  list() {
    return this.service.list();
  }

  @Get('status')
  @RequirePermissions('backup.view')
  @ApiOperation({ summary: 'Trạng thái sao lưu: bản gần nhất, định dạng, kiểm chứng, cảnh báo quá hạn' })
  status() {
    return this.service.status();
  }

  @Post()
  @RequirePermissions('backup.create')
  @ApiOperation({ summary: 'Sao lưu ngay (ghi vào lịch sử chạy của tác vụ db.backup)' })
  create(@CurrentUser() user: AccessContext) {
    return this.service.create(user, 'thu-cong');
  }

  @Post('cleanup')
  @RequirePermissions('backup.cleanup')
  @Audit({ module: 'BACKUP', action: 'CLEANUP', entity: 'backup_retention', description: 'Áp dụng chính sách giữ bộ sao lưu' })
  @ApiOperation({ summary: 'Dọn bộ backup cũ/tệp backup dở dang theo chính sách Sao lưu & lưu trữ' })
  cleanup(@CurrentUser() user: AccessContext) {
    return this.service.cleanup(user);
  }

  /**
   * Tải lên một tệp sao lưu: gửi nội dung tệp làm thân yêu cầu thô
   * (Content-Type: application/octet-stream), tên tệp gốc ở tham số ?name=
   */
  @Post('upload')
  @RequirePermissions('backup.restore')
  @ApiOperation({ summary: 'Tải lên tệp sao lưu (.json.gz) từ máy tính' })
  upload(@Req() req: Request, @Query('name') name: string, @CurrentUser() user: AccessContext) {
    return this.service.upload(req, name, user);
  }

  @Post('upload/bundle')
  @RequirePermissions('backup.restore')
  @ApiOperation({ summary: 'Tải lên một bộ sao lưu đầy đủ (.qlbsbak.tar.zst, .bundle.tar.gz cũ, hoặc bản .enc đã mã hoá) có kiểm tra SHA-256' })
  uploadPortableBundle(@Req() req: Request, @Query('name') name: string, @CurrentUser() user: AccessContext) {
    return this.service.uploadPortableBundle(req, name, user);
  }

  @Get(':name')
  @RequirePermissions('backup.view')
  @ApiOperation({ summary: 'Chi tiết một bản sao lưu (số dòng từng bảng, có phục hồi được không)' })
  detail(@Param('name') name: string) {
    return this.service.detail(name);
  }

  @Get(':name/bundle/download')
  @RequirePermissions('backup.download')
  @ApiOperation({ summary: 'Tải một file bundle đầy đủ (CSDL + HSBA/ảnh/phông + manifest kiểm tra) để cất ngoài máy chủ' })
  async downloadPortableBundle(@Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.service.downloadPortableBundle(name);
    res.set({
      'Content-Type': f.fileName.endsWith('.enc')
        ? 'application/octet-stream'
        : f.fileName.endsWith('.zst')
          ? 'application/zstd'
          : 'application/gzip',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(f.fileName)}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(f.stream);
  }

  @Get(':name/storage/download')
  @RequirePermissions('backup.download')
  @ApiOperation({ summary: 'Tải gói tệp lưu trữ đi kèm bản sao lưu (HSBA, ảnh khuôn mặt, phông tải lên)' })
  downloadStorage(@Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const f = this.service.downloadStorage(name);
    res.set({
      'Content-Type': f.fileName.endsWith('.zst') ? 'application/zstd' : 'application/gzip',
      'Content-Length': String(f.size),
      'Content-Disposition': `attachment; filename="${encodeURIComponent(f.fileName)}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(f.stream);
  }

  @Get(':name/download')
  @RequirePermissions('backup.download')
  @ApiOperation({ summary: 'Tải phần CSDL của bản sao lưu về máy' })
  download(@Param('name') name: string, @Res({ passthrough: true }) res: Response) {
    const f = this.service.download(name);
    res.set({
      'Content-Type': f.fileName.endsWith('.pgdump') ? 'application/octet-stream' : 'application/gzip',
      'Content-Length': String(f.size),
      'Content-Disposition': `attachment; filename="${encodeURIComponent(f.fileName)}"`,
      'Cache-Control': 'no-store',
    });
    return new StreamableFile(f.stream);
  }

  @Post(':name/verify')
  @RequirePermissions('backup.view')
  @ApiOperation({ summary: 'Kiểm chứng toàn vẹn một bộ sao lưu (SHA-256 từng phần + mục lục pg_dump)' })
  verify(@Param('name') name: string, @CurrentUser() user: AccessContext) {
    return this.service.verify(name, user);
  }

  @Delete(':name')
  @RequirePermissions('backup.delete')
  @ApiOperation({ summary: 'Xoá một tệp sao lưu' })
  remove(@Param('name') name: string, @CurrentUser() user: AccessContext) {
    return this.service.remove(name, user);
  }

  @Post(':name/restore')
  @RequirePermissions('backup.restore')
  @ApiOperation({ summary: 'Phục hồi toàn bộ dữ liệu từ bản sao lưu (tự tạo bản an toàn trước)' })
  restore(
    @Param('name') name: string,
    @Body() body: { confirm?: string },
    @CurrentUser() user: AccessContext,
    @ClientInfo() client: ClientMeta,
  ) {
    return this.service.restore(name, body?.confirm ?? '', user, client);
  }
}
