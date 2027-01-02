import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { PaginatedResponseDto } from '../../common/dto/pagination.dto';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AttributeTemplatesService } from './attribute-templates.service';
import {
  ProductAttributesDto,
  SaveProductAttributesDto,
} from './dto/attribute-template.dto';
import { AdminProductQueryDto } from './dto/product-query.dto';
import {
  BulkProductWebResultDto,
  ImageMatchDto,
  ProductDetailDto,
  ProductImageResponseDto,
  ProductListItemDto,
} from './dto/product-response.dto';
import {
  BulkEditProductsDto,
  BulkProductStatusDto,
  BulkProductWebDto,
  CreateProductDto,
  MatchImagesDto,
  RegisterProductImageDto,
  ReorderImagesDto,
  SlugQueryDto,
  UpdateProductDto,
  UpdateProductImageDto,
} from './dto/product.dto';
import { ProductsService } from './products.service';

@ApiTags('admin-products')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/products')
export class AdminProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly attributeTemplates: AttributeTemplatesService,
  ) {}

  @Get()
  @Permissions('product.read')
  @ApiOperation({ summary: 'Admin list products' })
  findAll(
    @Query() query: AdminProductQueryDto,
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    return this.productsService.findAllAdmin(query);
  }

  @Post('bulk-status')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Bulk activate/deactivate products' })
  bulkStatus(
    @Body() dto: BulkProductStatusDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ) {
    return this.productsService.bulkSetActive(dto, request.user.id);
  }

  @Post('bulk-web')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Publish products to the web store or unpublish' })
  @ApiOkResponse({ type: BulkProductWebResultDto })
  bulkWeb(
    @Body() dto: BulkProductWebDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<BulkProductWebResultDto> {
    return this.productsService.bulkSetWeb(dto, request.user.id);
  }

  @Post('bulk-edit')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Bulk change brand, category, POS state or SEO' })
  bulkEdit(
    @Body() dto: BulkEditProductsDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<{ updated: number }> {
    return this.productsService.bulkEdit(dto, request.user.id);
  }

  @Post('images/match')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Match image file names to SKUs or barcodes' })
  @ApiOkResponse({ type: [ImageMatchDto] })
  matchImages(@Body() dto: MatchImagesDto): Promise<ImageMatchDto[]> {
    return this.productsService.matchImages(dto);
  }

  @Get('slug')
  @Permissions('product.read')
  @ApiOperation({ summary: 'Check a web address or build a free one' })
  slug(
    @Query() query: SlugQueryDto,
  ): Promise<{ slug: string; available: boolean }> {
    return this.productsService.suggestSlug(query.text, query.excludeId);
  }

  @Get('next-sku')
  @Permissions('product.create')
  @ApiOperation({ summary: 'Next free ST code for a new product' })
  nextSku(): Promise<{ sku: string }> {
    return this.productsService.nextSku();
  }

  @Post(':id/featured')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Mark product as featured / update sort' })
  setFeatured(
    @Param('id', ParseUUIDPipe) id: string,
    @Body()
    body: { isFeatured: boolean; featuredSortOrder?: number },
    @Req() request: Request & { user: AuthenticatedUser },
  ) {
    return this.productsService.setFeatured(id, body, request.user.id);
  }

  @Get(':id')
  @Permissions('product.read')
  @ApiOkResponse({ type: ProductDetailDto })
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<ProductDetailDto> {
    return this.productsService.findAdminById(id);
  }

  @Post()
  @Permissions('product.create')
  @ApiCreatedResponse({ type: ProductDetailDto })
  create(
    @Body() dto: CreateProductDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductDetailDto> {
    return this.productsService.create(dto, request.user.id);
  }

  @Patch(':id')
  @Permissions('product.update')
  @ApiOkResponse({ type: ProductDetailDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductDetailDto> {
    return this.productsService.update(id, dto, request.user.id);
  }

  @Delete(':id')
  @Permissions('product.delete')
  @ApiOperation({ summary: 'Deactivate product (soft delete)' })
  @ApiOkResponse({ type: ProductDetailDto })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductDetailDto> {
    return this.productsService.softDelete(id, request.user.id);
  }

  @Get(':id/attributes')
  @Permissions('product.read')
  @ApiOperation({ summary: 'Technical attributes and the category template' })
  @ApiOkResponse({ type: ProductAttributesDto })
  attributes(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ProductAttributesDto> {
    return this.attributeTemplates.productAttributes(id);
  }

  @Put(':id/attributes')
  @Permissions('product.update')
  @ApiOperation({ summary: 'Replace the technical attributes of a product' })
  @ApiOkResponse({ type: ProductAttributesDto })
  saveAttributes(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveProductAttributesDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductAttributesDto> {
    return this.attributeTemplates.saveProductAttributes(
      id,
      dto.attributes,
      request.user.id,
    );
  }

  @Post(':id/images')
  @Permissions('product.update')
  @ApiCreatedResponse({ type: ProductImageResponseDto })
  registerImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RegisterProductImageDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductImageResponseDto> {
    return this.productsService.registerImage(id, dto, request.user.id);
  }

  @Patch(':id/images/:imageId')
  @Permissions('product.update')
  @ApiOkResponse({ type: ProductImageResponseDto })
  updateImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body() dto: UpdateProductImageDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductImageResponseDto> {
    return this.productsService.updateImage(id, imageId, dto, request.user.id);
  }

  @Delete(':id/images/:imageId')
  @Permissions('product.update')
  deleteImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() request: Request & { user: AuthenticatedUser },
  ) {
    return this.productsService.deleteImage(id, imageId, request.user.id);
  }

  @Post(':id/images/reorder')
  @Permissions('product.update')
  reorderImages(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReorderImagesDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductImageResponseDto[]> {
    return this.productsService.reorderImages(id, dto, request.user.id);
  }

  @Post(':id/images/:imageId/primary')
  @Permissions('product.update')
  setPrimary(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<ProductImageResponseDto> {
    return this.productsService.setPrimaryImage(id, imageId, request.user.id);
  }
}
