import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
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
  CreateSupplierDto,
  CreateSupplierPaymentDto,
  PaymentListQueryDto,
  ReasonDto,
  ReportQueryDto,
  SupplierAdjustmentDto,
  SupplierListQueryDto,
  UpdateSupplierDto,
} from './dto/purchasing.dto';
import { SupplierPaymentsService } from './supplier-payments.service';
import { SuppliersService } from './suppliers.service';

type StaffRequest = Request & { user: AuthenticatedUser };

@ApiTags('admin-suppliers')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/suppliers')
export class AdminSuppliersController {
  constructor(
    private readonly suppliers: SuppliersService,
    private readonly payments: SupplierPaymentsService,
  ) {}

  @Get()
  @Permissions('supplier.read')
  @ApiOperation({ summary: 'Tedarikçiler, alış, ödeme ve bakiyeleriyle' })
  list(@Query() query: SupplierListQueryDto) {
    return this.suppliers.list(query);
  }

  @Post()
  @Permissions('supplier.write')
  create(@Body() dto: CreateSupplierDto, @Req() request: StaffRequest) {
    return this.suppliers.create(dto, request.user);
  }

  @Get('payments')
  @Permissions('supplier.read')
  listPayments(@Query() query: PaymentListQueryDto) {
    return this.payments.list(query);
  }

  @Post('payments')
  @Permissions('supplier.payment')
  @ApiOperation({ summary: 'Kısmi veya tam ödeme; aynı istek bir kez işlenir' })
  pay(@Body() dto: CreateSupplierPaymentDto, @Req() request: StaffRequest) {
    return this.payments.create(dto, request.user);
  }

  @Post('payments/:id/reverse')
  @HttpCode(200)
  @Permissions('supplier.payment')
  @ApiOperation({ summary: 'Ödemeyi ters kayıtla geri alır' })
  reversePayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() request: StaffRequest,
  ) {
    return this.payments.reverse(id, dto.reason, request.user);
  }

  @Post('transactions/:id/reverse')
  @HttpCode(200)
  @Permissions('supplier.payment')
  @ApiOperation({ summary: 'Cari düzeltmeyi ters kayıtla geri alır' })
  reverseAdjustment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Req() request: StaffRequest,
  ) {
    return this.suppliers.reverseAdjustment(id, dto.reason, request.user);
  }

  @Get(':id')
  @Permissions('supplier.read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.get(id);
  }

  @Patch(':id')
  @Permissions('supplier.write')
  @ApiOperation({ summary: 'Düzenler; isActive ile pasife alır' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
    @Req() request: StaffRequest,
  ) {
    return this.suppliers.update(id, dto, request.user);
  }

  @Get(':id/products')
  @Permissions('supplier.read')
  products(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.products(id);
  }

  @Get(':id/open-invoices')
  @Permissions('supplier.read')
  openInvoices(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.openInvoices(id);
  }

  @Get(':id/statement')
  @Permissions('supplier.read')
  @ApiOperation({ summary: 'Cari ekstre: borç, alacak, yürüyen bakiye' })
  statement(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ReportQueryDto,
  ) {
    return this.suppliers.statement(id, query);
  }

  @Post(':id/adjustments')
  @Permissions('supplier.payment')
  @ApiOperation({ summary: 'Borç veya alacak düzeltme' })
  adjust(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SupplierAdjustmentDto,
    @Req() request: StaffRequest,
  ) {
    return this.suppliers.adjust(id, dto, request.user);
  }
}
