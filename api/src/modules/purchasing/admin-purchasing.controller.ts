import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  CreatePurchaseDto,
  CreatePurchaseReturnDto,
  PurchaseListQueryDto,
  PurchasingProductQueryDto,
  ReasonDto,
  ReportQueryDto,
  REPORTS,
  UpdatePurchaseDto,
} from './dto/purchasing.dto';
import type { ReportKind } from './dto/purchasing.dto';
import { PurchasesService } from './purchases.service';
import { PurchasingReportsService } from './purchasing-reports.service';

type StaffRequest = Request & { user: AuthenticatedUser };
const reportKind = new ParseEnumPipe(
  Object.fromEntries(REPORTS.map((kind) => [kind, kind])),
);

/** Every method checks the warehouses of the user in its service. */
@ApiTags('admin-purchasing')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/purchasing')
export class AdminPurchasingController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly reports: PurchasingReportsService,
  ) {}

  @Get('overview')
  @Permissions('purchasing.read')
  @ApiOperation({ summary: 'Satın alma özeti' })
  overview(@Req() request: StaffRequest) {
    return this.reports.overview(request.user);
  }

  @Get('warehouses')
  @Permissions('purchasing.read')
  warehouses(@Req() request: StaffRequest) {
    return this.purchases.warehouses(request.user);
  }

  @Get('products')
  @Permissions('purchasing.write')
  @ApiOperation({ summary: 'Barkod, kod veya adla ürün; son maliyetiyle' })
  products(@Query() query: PurchasingProductQueryDto) {
    return this.purchases.products(query.q);
  }

  @Get('reports/:kind')
  @Permissions('supplier.report')
  report(
    @Param('kind', reportKind) kind: ReportKind,
    @Query() query: ReportQueryDto,
    @Req() request: StaffRequest,
  ) {
    return this.reports.report(kind, query, request.user);
  }

  @Get('reports/:kind/excel')
  @Permissions('supplier.report')
  @Header(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async excel(
    @Param('kind', reportKind) kind: ReportKind,
    @Query() query: ReportQueryDto,
    @Req() request: StaffRequest,
  ) {
    return new StreamableFile(
      await this.reports.workbook(kind, query, request.user),
      { disposition: `attachment; filename="satin-alma-${kind}.xlsx"` },
    );
  }

  @Get('invoices')
  @Permissions('purchasing.read')
  @ApiOperation({ summary: 'Alış faturaları ve iadeler (type ile)' })
  list(@Query() query: PurchaseListQueryDto, @Req() request: StaffRequest) {
    return this.purchases.list(query, request.user);
  }

  @Post('invoices')
  @Permissions('purchasing.write')
  @ApiOperation({ summary: 'Taslak fatura; stok ve borç değişmez' })
  create(@Body() dto: CreatePurchaseDto, @Req() request: StaffRequest) {
    return this.purchases.create(dto, request.user);
  }

  @Get('invoices/:id')
  @Permissions('purchasing.read')
  get(@Param('id', ParseUUIDPipe) id: string, @Req() request: StaffRequest) {
    return this.purchases.get(id, request.user);
  }

  @Put('invoices/:id')
  @Permissions('purchasing.write')
  @ApiOperation({ summary: 'Taslağı bütün olarak kaydeder' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseDto,
    @Req() request: StaffRequest,
  ) {
    return this.purchases.update(id, dto, request.user);
  }

  @Post('invoices/:id/approve')
  @HttpCode(200)
  @Permissions('purchasing.approve')
  @ApiOperation({ summary: 'Stok, maliyet, borç ve durum tek işlemde' })
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.purchases.approve(id, request.user);
  }

  @Post('invoices/:id/cancel')
  @HttpCode(200)
  @Permissions('purchasing.cancel')
  @ApiOperation({ summary: 'Taslağı kapatır veya onaylı belgeyi geri alır' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() request: StaffRequest,
  ) {
    return this.purchases.cancel(id, dto.reason, request.user);
  }

  @Post('invoices/:id/returns')
  @Permissions('purchasing.return')
  @ApiOperation({ summary: 'Tedarikçiye iade; stok ve borç birlikte düşer' })
  createReturn(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePurchaseReturnDto,
    @Req() request: StaffRequest,
  ) {
    return this.purchases.createReturn(id, dto, request.user);
  }
}
