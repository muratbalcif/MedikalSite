import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AttributeTemplatesService } from './attribute-templates.service';
import {
  AttributeTemplateDto,
  CategoryTemplateDto,
  SaveAttributeTemplateDto,
} from './dto/attribute-template.dto';

@ApiTags('admin-attribute-templates')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/attribute-templates')
export class AdminAttributeTemplatesController {
  constructor(private readonly templates: AttributeTemplatesService) {}

  @Get()
  @Permissions('product.read')
  @ApiOperation({ summary: 'All templates with their fields and categories' })
  @ApiOkResponse({ type: [AttributeTemplateDto] })
  list(): Promise<AttributeTemplateDto[]> {
    return this.templates.list();
  }

  @Get('by-category/:categoryId')
  @Permissions('product.read')
  @ApiOperation({
    summary: 'Template of a category, or of its nearest parent with one',
  })
  @ApiOkResponse({ type: CategoryTemplateDto })
  byCategory(
    @Param('categoryId', ParseUUIDPipe) categoryId: string,
  ): Promise<CategoryTemplateDto> {
    return this.templates.forCategory(categoryId);
  }

  @Post()
  @Permissions('category.update')
  @ApiCreatedResponse({ type: AttributeTemplateDto })
  create(
    @Body() dto: SaveAttributeTemplateDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<AttributeTemplateDto> {
    return this.templates.create(dto, request.user.id);
  }

  @Put(':id')
  @Permissions('category.update')
  @ApiOperation({ summary: 'Save a template with all its fields and order' })
  @ApiOkResponse({ type: AttributeTemplateDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveAttributeTemplateDto,
    @Req() request: Request & { user: AuthenticatedUser },
  ): Promise<AttributeTemplateDto> {
    return this.templates.update(id, dto, request.user.id);
  }
}
