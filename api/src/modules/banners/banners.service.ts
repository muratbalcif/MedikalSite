import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BannerLinkType, Prisma } from '@prisma/client';
import { isSafeLink } from '../../common/utils/safe-link.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  BannerResponseDto,
  CreateBannerDto,
  UpdateBannerDto,
} from './dto/banner.dto';

@Injectable()
export class BannersService {
  constructor(private readonly prisma: PrismaService) {}

  async listPublic(): Promise<BannerResponseDto[]> {
    const now = new Date();
    const banners = await this.prisma.banner.findMany({
      where: {
        active: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return banners.map((b) => this.toResponse(b));
  }

  async listAdmin(): Promise<BannerResponseDto[]> {
    const banners = await this.prisma.banner.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return banners.map((b) => this.toResponse(b));
  }

  async getAdminById(id: string): Promise<BannerResponseDto> {
    const banner = await this.prisma.banner.findUnique({ where: { id } });
    if (!banner) {
      throw new NotFoundException('Banner not found');
    }
    return this.toResponse(banner);
  }

  async create(dto: CreateBannerDto): Promise<BannerResponseDto> {
    this.assertValid(dto);
    const banner = await this.prisma.banner.create({
      data: {
        name: dto.name,
        imageAlt: dto.imageAlt,
        buttonText: dto.buttonText,
        title: dto.title,
        subtitle: dto.subtitle,
        imageUrl: dto.imageUrl,
        mobileImageUrl: dto.mobileImageUrl,
        linkType: dto.linkType ?? BannerLinkType.NONE,
        linkValue: dto.linkValue,
        sortOrder: dto.sortOrder ?? 0,
        active: dto.active ?? true,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      },
    });
    return this.toResponse(banner);
  }

  async update(id: string, dto: UpdateBannerDto): Promise<BannerResponseDto> {
    const existing = await this.getAdminById(id);
    this.assertValid({ ...existing, ...dto });
    const data: Prisma.BannerUpdateInput = {
      name: dto.name,
      imageAlt: dto.imageAlt,
      buttonText: dto.buttonText,
      title: dto.title,
      imageUrl: dto.imageUrl,
      linkType: dto.linkType,
      sortOrder: dto.sortOrder,
      active: dto.active,
    };
    if (dto.subtitle !== undefined) data.subtitle = dto.subtitle;
    if (dto.mobileImageUrl !== undefined)
      data.mobileImageUrl = dto.mobileImageUrl;
    if (dto.linkValue !== undefined) data.linkValue = dto.linkValue;
    if (dto.startsAt !== undefined) {
      data.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    }
    if (dto.endsAt !== undefined) {
      data.endsAt = dto.endsAt ? new Date(dto.endsAt) : null;
    }

    const banner = await this.prisma.banner.update({ where: { id }, data });
    return this.toResponse(banner);
  }

  async remove(id: string): Promise<{ success: true }> {
    await this.getAdminById(id);
    await this.prisma.banner.update({
      where: { id },
      data: { active: false },
    });
    return { success: true };
  }

  private assertValid(banner: {
    linkType?: BannerLinkType;
    linkValue?: string | null;
    startsAt?: string | Date | null;
    endsAt?: string | Date | null;
  }): void {
    if (
      banner.linkType === BannerLinkType.URL &&
      !isSafeLink(banner.linkValue ?? '')
    ) {
      throw new BadRequestException(
        'Bağlantı / ile başlayan bir yol veya https adresi olmalı',
      );
    }
    if (
      banner.startsAt &&
      banner.endsAt &&
      new Date(banner.endsAt) <= new Date(banner.startsAt)
    ) {
      throw new BadRequestException(
        'Bitiş tarihi başlangıç tarihinden sonra olmalı',
      );
    }
  }

  private toResponse(banner: {
    id: string;
    name: string | null;
    imageAlt: string | null;
    buttonText: string | null;
    title: string;
    subtitle: string | null;
    imageUrl: string;
    mobileImageUrl: string | null;
    linkType: BannerLinkType;
    linkValue: string | null;
    sortOrder: number;
    active: boolean;
    startsAt: Date | null;
    endsAt: Date | null;
  }): BannerResponseDto {
    return { ...banner };
  }
}
