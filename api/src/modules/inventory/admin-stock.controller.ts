import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
  CountItemsDto,
  CountItemsQueryDto,
  CountListQueryDto,
  CreateCountDto,
  CreateTransferDto,
  StockAdjustDto,
  StockInDto,
  StockLimitsDto,
  StockListQueryDto,
  StockMovementQueryDto,
  StockOutDto,
  StockProductQueryDto,
  TransferListQueryDto,
  UpdateTransferDto,
  WarehouseFilterDto,
} from './dto/stock.dto';
import { StockDocumentsService } from './stock-documents.service';
import { StockReportsService } from './stock-reports.service';

type StaffRequest = Request & { user: AuthenticatedUser };

/** Every method checks the warehouses of the user in its service. */
@ApiTags('admin-stock')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/stock')
export class AdminStockController {
  constructor(
    private readonly documents: StockDocumentsService,
    private readonly reports: StockReportsService,
  ) {}

  @Get('overview')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Stok özeti: ürün, kritik, biten, değer, bugün' })
  overview(@Query() query: WarehouseFilterDto, @Req() request: StaffRequest) {
    return this.reports.overview(request.user, query.warehouseId);
  }

  @Get()
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Depo bazında ürün stokları' })
  list(@Query() query: StockListQueryDto, @Req() request: StaffRequest) {
    return this.reports.list(query, request.user);
  }

  @Get('critical')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Kritik stoklar (state ile biten / asgari altı)' })
  critical(@Query() query: StockListQueryDto, @Req() request: StaffRequest) {
    query.state ??= 'critical';
    return this.reports.list(query, request.user);
  }

  @Get('products')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Stok işlemi için ürün ara (barkod, kod, ad)' })
  products(@Query() query: StockProductQueryDto, @Req() request: StaffRequest) {
    return this.reports.products(query, request.user);
  }

  @Get('movements')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Stok hareketleri' })
  movements(
    @Query() query: StockMovementQueryDto,
    @Req() request: StaffRequest,
  ) {
    return this.reports.movements(query, request.user);
  }

  @Get('reports/value')
  @Permissions('stock.report')
  @ApiOperation({ summary: 'Depo bazında stok değeri' })
  value(@Query() query: WarehouseFilterDto, @Req() request: StaffRequest) {
    return this.reports.value(request.user, query.warehouseId);
  }

  @Get('reports/movements')
  @Permissions('stock.report')
  @ApiOperation({ summary: 'Hareket türüne göre toplamlar' })
  movementTotals(
    @Query() query: StockMovementQueryDto,
    @Req() request: StaffRequest,
  ) {
    return this.reports.movementTotals(query, request.user);
  }

  @Post('in')
  @HttpCode(200)
  @Permissions('stock.update')
  @ApiOperation({ summary: 'Stok girişi' })
  stockIn(@Body() dto: StockInDto, @Req() request: StaffRequest) {
    return this.documents.stockIn(dto, request.user);
  }

  @Post('out')
  @HttpCode(200)
  @Permissions('stock.update')
  @ApiOperation({ summary: 'Stok çıkışı' })
  stockOut(@Body() dto: StockOutDto, @Req() request: StaffRequest) {
    return this.documents.stockOut(dto, request.user);
  }

  @Post('adjust')
  @HttpCode(200)
  @Permissions('stock.adjust')
  @ApiOperation({ summary: 'Stoğu verilen miktara düzelt' })
  adjust(@Body() dto: StockAdjustDto, @Req() request: StaffRequest) {
    return this.documents.adjust(dto, request.user);
  }

  @Get('transfers')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Depo transferleri' })
  transfers(
    @Query() query: TransferListQueryDto,
    @Req() request: StaffRequest,
  ) {
    return this.documents.listTransfers(query, request.user);
  }

  @Post('transfers')
  @Permissions('stock.transfer')
  @ApiOperation({ summary: 'Taslak veya onay bekleyen transfer' })
  createTransfer(@Body() dto: CreateTransferDto, @Req() request: StaffRequest) {
    return this.documents.createTransfer(dto, request.user);
  }

  @Get('transfers/:id')
  @Permissions('stock.read')
  transfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.getTransfer(id, request.user);
  }

  @Patch('transfers/:id')
  @Permissions('stock.transfer')
  @ApiOperation({ summary: 'Taslağı düzenle veya onaya gönder' })
  updateTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransferDto,
    @Req() request: StaffRequest,
  ) {
    return this.documents.updateTransfer(id, dto, request.user);
  }

  @Post('transfers/:id/approve')
  @HttpCode(200)
  @Permissions('stock.transfer')
  approveTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.approveTransfer(id, request.user);
  }

  @Post('transfers/:id/complete')
  @HttpCode(200)
  @Permissions('stock.transfer')
  @ApiOperation({ summary: 'Stoğu kaynaktan düş, hedefe ekle' })
  completeTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.completeTransfer(id, request.user);
  }

  @Post('transfers/:id/cancel')
  @HttpCode(200)
  @Permissions('stock.transfer')
  cancelTransfer(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.cancelTransfer(id, request.user);
  }

  @Get('counts')
  @Permissions('stock.count')
  @ApiOperation({ summary: 'Stok sayımları' })
  counts(@Query() query: CountListQueryDto, @Req() request: StaffRequest) {
    return this.documents.listCounts(query, request.user);
  }

  @Post('counts')
  @Permissions('stock.count')
  @ApiOperation({ summary: 'Sayım başlat' })
  createCount(@Body() dto: CreateCountDto, @Req() request: StaffRequest) {
    return this.documents.createCount(dto, request.user);
  }

  @Get('counts/:id')
  @Permissions('stock.count')
  count(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: CountItemsQueryDto,
    @Req() request: StaffRequest,
  ) {
    return this.documents.getCount(id, query, request.user);
  }

  @Put('counts/:id/items')
  @Permissions('stock.count')
  @ApiOperation({ summary: 'Sayılan miktarları kaydet' })
  saveCountItems(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CountItemsDto,
    @Req() request: StaffRequest,
  ) {
    return this.documents.saveCountItems(id, dto, request.user);
  }

  @Post('counts/:id/complete')
  @HttpCode(200)
  @Permissions('stock.count')
  @ApiOperation({ summary: 'Farkları stoğa işle ve sayımı kapat' })
  completeCount(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.completeCount(id, request.user);
  }

  @Post('counts/:id/cancel')
  @HttpCode(200)
  @Permissions('stock.count')
  cancelCount(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: StaffRequest,
  ) {
    return this.documents.cancelCount(id, request.user);
  }

  @Get(':productId')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'Bir ürünün depolardaki stoğu' })
  product(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Req() request: StaffRequest,
  ) {
    return this.reports.product(productId, request.user);
  }

  @Patch(':productId/limits')
  @Permissions('stock.update')
  @ApiOperation({ summary: 'Asgari ve azami stok' })
  limits(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: StockLimitsDto,
    @Req() request: StaffRequest,
  ) {
    return this.documents.setLimits(productId, dto, request.user);
  }
}
