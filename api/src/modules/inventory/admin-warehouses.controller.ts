import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  WarehouseUsersDto,
} from './dto/stock.dto';
import { WarehousesService } from './warehouses.service';

type StaffRequest = Request & { user: AuthenticatedUser };

@ApiTags('admin-warehouses')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/warehouses')
export class AdminWarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}

  @Get()
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Kullanıcının görebildiği depolar' })
  list(@Req() request: StaffRequest) {
    return this.warehouses.list(request.user);
  }

  @Get('staff')
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Depoya atanabilecek çalışanlar' })
  staff() {
    return this.warehouses.staff();
  }

  @Get(':id')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Depo ayrıntısı' })
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: StaffRequest) {
    return this.warehouses.get(id, request.user);
  }

  @Post()
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Yeni depo' })
  create(@Body() dto: CreateWarehouseDto, @Req() request: StaffRequest) {
    return this.warehouses.create(dto, request.user);
  }

  @Patch(':id')
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Depoyu düzenle, pasife al veya aç' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseDto,
    @Req() request: StaffRequest,
  ) {
    return this.warehouses.update(id, dto, request.user);
  }

  @Post(':id/default')
  @HttpCode(200)
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Varsayılan depo yap (web siparişleri buradan)' })
  setDefault(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.warehouses.setDefault(id, request.user);
  }

  @Put(':id/users')
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Depoda çalışabilecek kullanıcılar' })
  setUsers(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: WarehouseUsersDto,
    @Req() request: StaffRequest,
  ) {
    return this.warehouses.setUsers(id, dto.userIds, request.user);
  }

  @Delete(':id')
  @HttpCode(204)
  @Permissions('warehouse.manage')
  @ApiOperation({ summary: 'Hiç kullanılmamış depoyu sil' })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ): Promise<void> {
    return this.warehouses.remove(id, request.user);
  }
}
