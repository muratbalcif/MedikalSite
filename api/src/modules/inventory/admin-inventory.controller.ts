import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import {
  PaginatedResponseDto,
  PaginationQueryDto,
} from '../../common/dto/pagination.dto';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  AdjustStockDto,
  BulkStockDto,
  BulkStockResultDto,
  CriticalInventoryItemDto,
  InventoryResponseDto,
  InventoryTransactionResponseDto,
  StockQuantityDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';
import { StockAccessService } from './stock-access.service';

@ApiTags('admin-inventory')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
/** The default warehouse only; `admin/stock` covers all warehouses. */
@Controller('admin/inventory')
export class AdminInventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly access: StockAccessService,
  ) {}

  @Get()
  @Permissions('stock.read')
  @ApiOperation({ summary: 'List inventory records' })
  async findAll(
    @Query() query: PaginationQueryDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<PaginatedResponseDto<InventoryResponseDto>> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.findAll(query);
  }

  @Get('critical')
  @Permissions('stock.read')
  @ApiOperation({ summary: 'List products at or below minimum stock' })
  @ApiOkResponse({ type: [CriticalInventoryItemDto] })
  async findCritical(
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<CriticalInventoryItemDto[]> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.findCritical();
  }

  @Get(':productId')
  @Permissions('stock.read')
  @ApiOkResponse({ type: InventoryResponseDto })
  async findOne(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<InventoryResponseDto> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.getInventory(productId);
  }

  @Get(':productId/transactions')
  @Permissions('stock.read')
  async findTransactions(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Query() query: PaginationQueryDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<PaginatedResponseDto<InventoryTransactionResponseDto>> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.getTransactions(productId, query);
  }

  @Post('bulk')
  @Permissions('stock.update')
  @ApiOperation({ summary: 'Same stock change for many products' })
  @ApiOkResponse({ type: BulkStockResultDto })
  async bulk(
    @Body() dto: BulkStockDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<BulkStockResultDto> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.bulkUpdate(dto, request.user.id);
  }

  @Post(':productId/increase')
  @Permissions('stock.update')
  async increase(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: StockQuantityDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<InventoryResponseDto> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.increaseStock(productId, dto.quantity, {
      note: dto.note,
      createdBy: request.user.id,
    });
  }

  @Post(':productId/decrease')
  @Permissions('stock.update')
  async decrease(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: StockQuantityDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<InventoryResponseDto> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.decreaseStock(productId, dto.quantity, {
      note: dto.note,
      createdBy: request.user.id,
    });
  }

  @Post(':productId/adjust')
  @Permissions('stock.update')
  async adjust(
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: AdjustStockDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<InventoryResponseDto> {
    await this.access.assertDefault(request.user);
    return this.inventoryService.adjustStock(productId, dto.quantity, {
      note: dto.note,
      createdBy: request.user.id,
    });
  }
}
