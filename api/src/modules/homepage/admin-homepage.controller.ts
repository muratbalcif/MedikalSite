import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  CreateSectionDto,
  ReorderSectionsDto,
  RestoreRevisionDto,
  UpdateHomepageDto,
  UpdateSectionDto,
} from './dto/homepage.dto';
import { HomepageAdminService } from './homepage-admin.service';

type AdminRequest = Request & { user: AuthenticatedUser };

@ApiTags('admin-homepage')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/homepage')
export class AdminHomepageController {
  constructor(private readonly homepage: HomepageAdminService) {}

  @Get()
  @Permissions('site.read')
  @ApiOperation({ summary: 'Draft SEO/settings and publish state' })
  get() {
    return this.homepage.getHomepage();
  }

  @Patch()
  @Permissions('site.update')
  @ApiOperation({ summary: 'Update draft SEO and storefront settings' })
  update(@Body() dto: UpdateHomepageDto, @Req() request: AdminRequest) {
    return this.homepage.updateHomepage(dto, request.user.id);
  }

  @Get('sections')
  @Permissions('site.read')
  listSections() {
    return this.homepage.listSections();
  }

  @Post('sections')
  @Permissions('site.update')
  createSection(@Body() dto: CreateSectionDto, @Req() request: AdminRequest) {
    return this.homepage.createSection(dto, request.user.id);
  }

  @Patch('sections/reorder')
  @Permissions('site.update')
  reorder(@Body() dto: ReorderSectionsDto, @Req() request: AdminRequest) {
    return this.homepage.reorderSections(dto.ids, request.user.id);
  }

  @Patch('sections/:id')
  @Permissions('site.update')
  updateSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSectionDto,
    @Req() request: AdminRequest,
  ) {
    return this.homepage.updateSection(id, dto, request.user.id);
  }

  @Post('sections/:id/duplicate')
  @Permissions('site.update')
  duplicateSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AdminRequest,
  ) {
    return this.homepage.duplicateSection(id, request.user.id);
  }

  @Delete('sections/:id')
  @Permissions('site.update')
  deleteSection(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AdminRequest,
  ) {
    return this.homepage.deleteSection(id, request.user.id);
  }

  @Post('draft')
  @Permissions('site.update')
  @ApiOperation({ summary: 'Save the current draft as a restorable revision' })
  saveDraft(@Req() request: AdminRequest) {
    return this.homepage.saveDraft(request.user.id);
  }

  @Post('preview-token')
  @Permissions('site.read')
  previewToken() {
    return this.homepage.createPreviewToken();
  }

  @Post('publish')
  @Permissions('site.update')
  publish(@Req() request: AdminRequest) {
    return this.homepage.publish(request.user.id);
  }

  @Get('revisions')
  @Permissions('site.read')
  listRevisions() {
    return this.homepage.listRevisions();
  }

  @Post('revisions/:id/restore')
  @Permissions('site.update')
  restore(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RestoreRevisionDto,
    @Req() request: AdminRequest,
  ) {
    return this.homepage.restoreRevision(
      id,
      dto.publish ?? false,
      request.user.id,
    );
  }
}
