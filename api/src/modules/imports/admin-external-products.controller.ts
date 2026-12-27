import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { memoryStorage } from 'multer';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { EnvironmentVariables } from '../../config/env.validation';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { AuditService } from '../audit/audit.service';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  ApproveExternalProductDto,
  ExternalProductFilterDto,
  ExternalProductQueryDto,
  ImportExternalProductsDto,
  StageExternalProductsDto,
  UpdateExternalProductDto,
} from './dto/external-product.dto';
import { ExternalProductsService } from './external-products.service';
import { parseSpreadsheet } from './spreadsheet';
import { spreadsheetFileFilter } from './spreadsheet-guard';

type AdminRequest = Request & { user: AuthenticatedUser };

@ApiTags('admin-external-products')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/external-products')
export class AdminExternalProductsController {
  constructor(
    private readonly products: ExternalProductsService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  @Get()
  @Permissions('import.read')
  @ApiOperation({ summary: 'List candidate products from outside catalogs' })
  async list(@Query() query: ExternalProductQueryDto) {
    const { items, total, page, limit } = await this.products.list({
      ...query,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
    });
    return buildPaginatedResponse(items, total, page, limit);
  }

  @Get('report')
  @Permissions('import.read')
  @ApiOperation({ summary: 'Category, brand and import status counts' })
  report(@Query() query: ExternalProductFilterDto) {
    return this.products.report(query.source);
  }

  @Post('upload')
  @Permissions('import.create')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Add candidates from a CSV/XLSX file' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 15 * 1024 * 1024 },
      fileFilter: spreadsheetFileFilter,
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: StageExternalProductsDto,
    @Req() request: AdminRequest,
  ) {
    if (!file?.buffer) throw new BadRequestException('Dosya seçin');
    const rows = parseSpreadsheet(file.buffer, file.originalname);
    const maxRows = this.config.get('MAX_IMPORT_ROWS', { infer: true }) ?? 5000;
    if (rows.length > maxRows) {
      throw new BadRequestException(`Dosyada en çok ${maxRows} satır olabilir`);
    }
    const result = await this.products.stage(dto.source, rows);
    await this.log(request, 'EXTERNAL_PRODUCTS_STAGED', null, {
      source: result.source,
      added: result.added,
      rejected: result.rejected,
    });
    return result;
  }

  @Post('import')
  @Permissions('import.create', 'product.create')
  @ApiOperation({
    summary: 'Create inactive products without price or stock from candidates',
  })
  async import(
    @Body() dto: ImportExternalProductsDto,
    @Req() request: AdminRequest,
  ) {
    const result = await this.products.import(dto);
    await this.log(request, 'EXTERNAL_PRODUCTS_IMPORTED', null, result);
    return result;
  }

  @Patch(':id')
  @Permissions('import.create')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExternalProductDto,
  ) {
    return this.products.update(id, dto);
  }

  @Post(':id/approve')
  @Permissions('product.update', 'pricing.create', 'stock.update')
  @ApiOperation({ summary: 'Set price and stock, then activate the product' })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveExternalProductDto,
    @Req() request: AdminRequest,
  ) {
    const row = await this.products.approve(id, dto, request.user.id);
    await this.log(request, 'EXTERNAL_PRODUCT_APPROVED', id, {
      productId: row.importedProductId,
      price: dto.price,
      stock: dto.stock,
    });
    return row;
  }

  private log(
    request: AdminRequest,
    action: string,
    entityId: string | null,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.log({
      adminUserId: request.user.id,
      action,
      entityType: 'ExternalProductImport',
      entityId,
      metadata,
    });
  }
}
