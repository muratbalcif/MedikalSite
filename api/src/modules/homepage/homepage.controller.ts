import { Controller, Get, Headers, Req, UseGuards } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { OptionalJwtAccessGuard } from '../auth/guards/optional-jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { HomepageAdminService } from './homepage-admin.service';
import { HomepagePublicService } from './homepage-public.service';

@ApiTags('homepage')
@Controller('homepage')
export class HomepageController {
  constructor(
    private readonly homepage: HomepagePublicService,
    private readonly drafts: HomepageAdminService,
  ) {}

  // All storefront visitors reach the API from the web server's single IP, so the
  // per-IP limit would take the homepage down; responses are cached instead.
  @SkipThrottle()
  @Get()
  @UseGuards(OptionalJwtAccessGuard)
  @ApiOperation({ summary: 'Published homepage with resolved section data' })
  getPublished(@Req() request: Request & { user?: AuthenticatedUser }) {
    return this.homepage.getPublished(
      request.user
        ? { customerId: request.user.id, userType: request.user.userType }
        : {},
    );
  }

  @SkipThrottle()
  @Get('settings')
  @ApiOperation({ summary: 'Announcement bar, contact and social links' })
  getSettings() {
    return this.homepage.getSettings();
  }

  @Get('preview')
  @ApiHeader({ name: 'x-preview-token' })
  @ApiOperation({ summary: 'Draft homepage, only with an admin preview token' })
  async getPreview(@Headers('x-preview-token') token = '') {
    return this.homepage.render(
      await this.drafts.getPreviewSnapshot(token),
      {},
      true,
    );
  }
}
