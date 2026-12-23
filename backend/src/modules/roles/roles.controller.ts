import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { Audit, CurrentUser, RequirePermissions, AuthenticatedOnly } from '../../common/decorators';
import type { AccessContext } from '../../common/types/access-context';
import { AdvancedQueryDto } from '../../common/dto/query.dto';
import { CreateRoleDto, RolesService, UpdateRoleDto } from './roles.service';
import { PermissionCopyDto } from '../users/dto/user.dto';

class SetPermissionsDto {
  @IsArray()
  @IsString({ each: true })
  permissionCodes!: string[];
}

class TogglePermissionDto {
  @IsString()
  permissionCode!: string;

  @IsBoolean()
  granted!: boolean;
}

class AssignUsersDto {
  @IsArray()
  @IsInt({ each: true })
  userIds!: number[];

  @IsOptional()
  @IsBoolean()
  granted?: boolean;
}

class OverrideDto {
  @IsString() permissionCode!: string;
  @IsString() effect!: 'GRANT' | 'DENY';
  @IsString() reason!: string;
  @IsOptional() @IsString() expiresAt?: string | null;
}

class ScopeOverrideDto {
  @IsString() scope!: 'OWN' | 'DEPT' | 'ALL';
  @IsOptional() @IsArray() @IsInt({ each: true }) departmentIds?: number[];
  @IsString() reason!: string;
  @IsOptional() @IsString() expiresAt?: string | null;
}

class DuplicateRoleDto {
  @IsString()
  code!: string;

  @IsOptional()
  @IsString()
  name?: string;
}

@ApiTags('Vai trò & phân quyền')
@ApiBearerAuth()
@Controller('roles')
export class RolesController {
  constructor(private readonly service: RolesService) {}

  @Get()
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Danh sách vai trò' })
  list(@Query() query: AdvancedQueryDto) {
    return this.service.list(query);
  }

  @AuthenticatedOnly()
  @Get('all')
  @ApiOperation({ summary: 'Toàn bộ vai trò đang hoạt động (cho ô chọn)' })
  all() {
    return this.service.all();
  }

  @Get('matrix')
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Ma trận vai trò × quyền phục vụ giao diện phân quyền' })
  matrix() {
    return this.service.matrix();
  }

  @Get('users/options')
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Tìm tài khoản cho thẻ Quyền theo tài khoản theo tên/tài khoản/MANV/khoa/chức danh (toàn bộ tài khoản, mặc định tối đa 500, trần 1000)' })
  userOptions(@Query('q') q?: string, @Query('limit') limit?: string) {
    return this.service.userOptions(q ?? '', limit ? Number(limit) : undefined);
  }

  @Get('users/:userId/permission-copy-preview')
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Xem trước diff sao chép quyền hiệu lực từ tài khoản nguồn (sourceUserId)' })
  permissionCopyPreview(
    @Param('userId', ParseIntPipe) userId: number,
    @Query('sourceUserId') sourceUserId: string,
    @CurrentUser() actor: AccessContext,
  ) { return this.service.permissionCopyPreview(userId, Number(sourceUserId), actor); }

  @Post('users/:userId/permission-copy')
  @RequirePermissions('role.update')
  @ApiOperation({ summary: 'Dán quyền: đồng bộ quyền hiệu lực theo tài khoản nguồn bằng ngoại lệ cấp/thu (không đổi vai trò), bắt buộc lý do' })
  permissionCopy(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: PermissionCopyDto,
    @CurrentUser() actor: AccessContext,
  ) { return this.service.applyPermissionCopy(userId, dto, actor); }

  @Get('users/:userId/effective')
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Quyền hiệu lực cuối cùng của một tài khoản + nguồn từng quyền' })
  effective(@Param('userId', ParseIntPipe) userId: number) { return this.service.effectivePermissions(userId); }

  @Put('users/:userId/override')
  @RequirePermissions('role.update')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'user_permission_override', description: 'Cấp/thu ngoại lệ quyền theo tài khoản' })
  setOverride(@Param('userId', ParseIntPipe) userId: number, @Body() dto: OverrideDto, @CurrentUser() actor: AccessContext) {
    return this.service.setOverride(userId, dto, actor);
  }

  @Put('users/:userId/scope-override')
  @RequirePermissions('role.update')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'user_scope_override', description: 'Đặt ngoại lệ phạm vi dữ liệu theo tài khoản' })
  @ApiOperation({ summary: 'Đặt ngoại lệ phạm vi Toàn viện/Khoa/Cá nhân (lý do bắt buộc, mở rộng bắt buộc thời hạn)' })
  setScopeOverride(@Param('userId', ParseIntPipe) userId: number, @Body() dto: ScopeOverrideDto, @CurrentUser() actor: AccessContext) {
    return this.service.setScopeOverride(userId, dto, actor);
  }

  @Delete('users/:userId/scope-override')
  @RequirePermissions('role.update')
  @Audit({ module: 'ADMIN', action: 'DELETE', entity: 'user_scope_override', description: 'Gỡ ngoại lệ phạm vi dữ liệu theo tài khoản' })
  removeScopeOverride(@Param('userId', ParseIntPipe) userId: number, @CurrentUser() actor: AccessContext) {
    return this.service.removeScopeOverride(userId, actor);
  }

  @Delete('users/:userId/override/:permissionCode')
  @RequirePermissions('role.update')
  removeOverride(@Param('userId', ParseIntPipe) userId: number, @Param('permissionCode') code: string, @CurrentUser() actor: AccessContext) {
    return this.service.removeOverride(userId, code, actor);
  }

  @Get(':id')
  @RequirePermissions('role.view')
  @ApiOperation({ summary: 'Chi tiết vai trò kèm quyền và thành viên' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  @RequirePermissions('role.create')
  @Audit({ module: 'ADMIN', action: 'CREATE', entity: 'role', description: 'Thêm vai trò' })
  @ApiOperation({ summary: 'Thêm vai trò mới' })
  create(@Body() dto: CreateRoleDto, @CurrentUser() actor: AccessContext) {
    return this.service.create(dto, actor);
  }

  @Put(':id')
  @RequirePermissions('role.update')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'role', description: 'Sửa vai trò' })
  @ApiOperation({ summary: 'Cập nhật vai trò' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRoleDto, @CurrentUser() actor: AccessContext) {
    return this.service.update(id, dto, actor);
  }

  @Put(':id/permissions')
  @RequirePermissions('role.update')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'role', description: 'Gán quyền cho vai trò' })
  @ApiOperation({ summary: 'Gán lại toàn bộ tập quyền của vai trò' })
  setPermissions(@Param('id', ParseIntPipe) id: number, @Body() dto: SetPermissionsDto, @CurrentUser() actor: AccessContext) {
    return this.service.setPermissions(id, dto.permissionCodes, actor);
  }

  @Patch(':id/permissions')
  @RequirePermissions('role.update')
  @ApiOperation({ summary: 'Bật/tắt một quyền của vai trò' })
  togglePermission(@Param('id', ParseIntPipe) id: number, @Body() dto: TogglePermissionDto, @CurrentUser() actor: AccessContext) {
    return this.service.togglePermission(id, dto.permissionCode, dto.granted, actor);
  }

  @Post(':id/users')
  @RequirePermissions('user.assign-role')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'role', description: 'Gán vai trò cho người dùng' })
  @ApiOperation({ summary: 'Gán vai trò cho nhiều người dùng' })
  assignUsers(@Param('id', ParseIntPipe) id: number, @Body() dto: AssignUsersDto, @CurrentUser() actor: AccessContext) {
    return this.service.assignToUsers(id, dto.userIds, dto.granted ?? true, actor);
  }

  @Post(':id/duplicate')
  @RequirePermissions('role.create')
  @ApiOperation({ summary: 'Nhân bản vai trò' })
  duplicate(@Param('id', ParseIntPipe) id: number, @Body() dto: DuplicateRoleDto, @CurrentUser() actor: AccessContext) {
    return this.service.duplicate(id, dto.code, dto.name, actor);
  }

  @Delete(':id')
  @RequirePermissions('role.delete')
  @Audit({ module: 'ADMIN', action: 'DELETE', entity: 'role', description: 'Xoá vai trò' })
  @ApiOperation({ summary: 'Xoá vai trò' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
