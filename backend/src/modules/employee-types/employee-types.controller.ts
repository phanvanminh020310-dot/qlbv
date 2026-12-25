import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Audit, RequirePermissions, AuthenticatedOnly } from '../../common/decorators';
import { CreateEmployeeTypeDto, EmployeeTypeQueryDto, UpdateEmployeeTypeDto } from './employee-types.dto';
import { EmployeeTypesService } from './employee-types.service';

@ApiTags('Danh mục loại nhân viên')
@ApiBearerAuth()
@Controller('employee-types')
export class EmployeeTypesController {
  constructor(private readonly service: EmployeeTypesService) {}

  @Get()
  @RequirePermissions('employee_type.view')
  @ApiOperation({ summary: 'Danh sách loại nhân viên' })
  list(@Query() query: EmployeeTypeQueryDto) {
    return this.service.list(query);
  }

  @Get('filter-values')
  @RequirePermissions('employee_type.view')
  @ApiOperation({ summary: 'Giá trị phân biệt cho popup lọc cột Excel' })
  filterValues(@Query() query: any) {
    return this.service.filterValues(query);
  }

  @AuthenticatedOnly()
  @Get('options')
  @ApiOperation({ summary: 'Danh sách loại nhân viên đang dùng cho ô chọn' })
  options() {
    return this.service.options();
  }

  @Get(':id')
  @RequirePermissions('employee_type.view')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  @RequirePermissions('employee_type.create')
  @Audit({ module: 'ADMIN', action: 'CREATE', entity: 'employee_type', description: 'Thêm loại nhân viên' })
  create(@Body() dto: CreateEmployeeTypeDto) {
    return this.service.create(dto);
  }

  @Put(':id')
  @RequirePermissions('employee_type.update')
  @Audit({ module: 'ADMIN', action: 'UPDATE', entity: 'employee_type', description: 'Sửa loại nhân viên' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateEmployeeTypeDto) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @RequirePermissions('employee_type.delete')
  @Audit({ module: 'ADMIN', action: 'DELETE', entity: 'employee_type', description: 'Xoá loại nhân viên' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
