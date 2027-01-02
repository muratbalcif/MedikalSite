import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { omit } from '../../common/utils/omit.util';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  CreatePosSaleDto,
  PosCatalogPageDto,
  PosCatalogQueryDto,
  PosProductLookupDto,
  PosProductLookupQueryDto,
  PosProductsByIdQueryDto,
  PosRecentProductsQueryDto,
  PosRegisterDto,
  PosSaleResponseDto,
} from './dto/pos.dto';
import { CustomerAccountsService } from '../crm/customer-accounts.service';
import { PosCollectDto } from '../crm/dto/accounts.dto';
import { StockAccessService } from '../inventory/stock-access.service';
import { CreatePosReturnDto, PosReturnResponseDto } from './dto/pos-phase5.dto';
import { PosReturnService } from './pos-return.service';
import { PosService } from './pos.service';

@ApiTags('pos')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('pos')
export class PosController {
  constructor(
    private readonly posService: PosService,
    private readonly posReturns: PosReturnService,
    private readonly access: StockAccessService,
    private readonly accounts: CustomerAccountsService,
  ) {}

  @Get('customers/:id/account')
  @Permissions('pos.sell')
  @ApiOperation({ summary: 'Seçilen müşterinin bakiyesi ve açık borçları' })
  async customerAccount(@Param('id', ParseUUIDPipe) id: string) {
    return omit(
      await this.accounts.summary(id),
      'totalSales',
      'totalCollected',
    );
  }

  @Post('customers/:id/payments')
  @Permissions('customer.payment')
  @ApiOperation({ summary: 'Kasada tahsilat; aynı requestId bir kez işlenir' })
  collect(
    @Req() request: Request & { user: AuthenticatedUser },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PosCollectDto,
  ) {
    return this.accounts.collect(id, dto, request.user);
  }

  @Get('registers')
  @Permissions('pos.read')
  @ApiOperation({ summary: 'Aktif POS kasaları' })
  @ApiOkResponse({ type: [PosRegisterDto] })
  listRegisters(
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<PosRegisterDto[]> {
    return this.posService.listRegisters(request.user);
  }

  @Get('products/lookup')
  @Permissions('pos.sell')
  @ApiOperation({
    summary: 'Barkod / SKU / ürün adı ile ürün ara (fiyat backend’den)',
  })
  @ApiOkResponse({ type: [PosProductLookupDto] })
  async lookup(
    @Req() request: Request & { user: AuthenticatedUser },
    @Query() query: PosProductLookupQueryDto,
  ): Promise<PosProductLookupDto[]> {
    await this.access.assertPosRead(request.user, query.warehouseId);
    return this.posService.lookupProduct(
      query.q,
      query.customerId,
      query.categoryId,
      query.warehouseId,
    );
  }

  @Get('products/catalog')
  @Permissions('pos.sell')
  @ApiOperation({ summary: 'Çevrimdışı ürün listesi için tüm POS ürünleri' })
  @ApiOkResponse({ type: PosCatalogPageDto })
  async catalog(
    @Req() request: Request & { user: AuthenticatedUser },
    @Query() query: PosCatalogQueryDto,
  ): Promise<PosCatalogPageDto> {
    await this.access.assertPosRead(request.user, query.warehouseId);
    return this.posService.catalog(query);
  }

  @Get('products')
  @Permissions('pos.sell')
  @ApiOperation({ summary: 'Sepetteki ürünlerin güncel fiyat ve stoğu' })
  @ApiOkResponse({ type: [PosProductLookupDto] })
  async productsById(
    @Req() request: Request & { user: AuthenticatedUser },
    @Query() query: PosProductsByIdQueryDto,
  ): Promise<PosProductLookupDto[]> {
    await this.access.assertPosRead(request.user, query.warehouseId);
    return this.posService.productsById(
      query.ids,
      query.customerId,
      query.warehouseId,
    );
  }

  @Get('products/recent')
  @Permissions('pos.sell')
  @ApiOperation({ summary: 'Bu kasada son satılan ürünler' })
  @ApiOkResponse({ type: [PosProductLookupDto] })
  async recent(
    @Req() request: Request & { user: AuthenticatedUser },
    @Query() query: PosRecentProductsQueryDto,
  ): Promise<PosProductLookupDto[]> {
    await this.access.assertPosRead(request.user, query.warehouseId);
    return this.posService.recentProducts(
      query.registerId,
      query.customerId,
      query.warehouseId,
    );
  }

  @Get('sales/by-number/:saleNumber')
  @Permissions('pos.read')
  @ApiOperation({ summary: 'Satış numarası ile POS satış getir' })
  @ApiOkResponse({ type: PosSaleResponseDto })
  getSaleByNumber(
    @Req() request: Request & { user: AuthenticatedUser },
    @Param('saleNumber') saleNumber: string,
  ): Promise<PosSaleResponseDto> {
    return this.posService.getSaleByNumber(saleNumber, request.user);
  }

  @Get('sales/by-key/:key')
  @Permissions('pos.sell')
  @ApiOperation({
    summary: 'Yanıtı alınamayan satış kaydedildi mi (kendi Idempotency-Key)',
  })
  @ApiOkResponse({ type: PosSaleResponseDto })
  getSaleByKey(
    @Req() request: Request & { user: AuthenticatedUser },
    @Param('key') key: string,
  ): Promise<PosSaleResponseDto> {
    return this.posService.getSaleByKey(key, request.user);
  }

  @Get('sales/:id')
  @Permissions('pos.read')
  @ApiOperation({ summary: 'POS satış detayı' })
  @ApiOkResponse({ type: PosSaleResponseDto })
  getSale(
    @Req() request: Request & { user: AuthenticatedUser },
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PosSaleResponseDto> {
    return this.posService.getOwnSaleById(id, request.user);
  }

  @Post('sales')
  @Permissions('pos.sell')
  @ApiOperation({
    summary: 'POS satışını tek transaction’da tamamla',
    description:
      'Fiyat, stok, ödeme toplamı backend’de doğrulanır. Idempotency-Key desteklenir. ' +
      'Müşterili satışlarda AccountTransaction: SALE:POS:{id} (DEBIT) + PAYMENT:POS:{paymentId} (CREDIT); ' +
      'ON_ACCOUNT yalnızca DEBIT. Misafir satışta cari kaydı yok.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Retry güvenliği — aynı key ikinci satış oluşturmaz, farklı içerikle 409',
  })
  @ApiOkResponse({ type: PosSaleResponseDto })
  createSale(
    @Req() request: Request & { user: AuthenticatedUser },
    @Body() dto: CreatePosSaleDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PosSaleResponseDto> {
    return this.posService.createSale(
      dto,
      request.user,
      idempotencyKey ?? null,
    );
  }

  @Post('sales/:id/returns')
  @Permissions('pos.refund')
  @ApiOperation({ summary: 'POS satış iadesi (partial/full)' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
  })
  @ApiOkResponse({ type: PosReturnResponseDto })
  createReturn(
    @Req() request: Request & { user: AuthenticatedUser },
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePosReturnDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ): Promise<PosReturnResponseDto> {
    return this.posReturns.createReturn(
      id,
      dto,
      request.user,
      idempotencyKey ?? null,
    );
  }
}
