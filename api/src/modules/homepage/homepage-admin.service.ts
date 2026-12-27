import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  Homepage,
  HomepageRevisionStatus,
  HomepageSection,
  Prisma,
} from '@prisma/client';
import { isDeepStrictEqual } from 'util';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateSectionDto,
  UpdateHomepageDto,
  UpdateSectionDto,
} from './dto/homepage.dto';
import {
  buildDefaultSections,
  DEFAULT_SEO,
  DEFAULT_SETTINGS,
} from './homepage-defaults';
import {
  collectRefs,
  HomepageSeo,
  HomepageSettings,
  SectionConfig,
  seoSchema,
  settingsSchema,
  validateSectionConfig,
  validateWith,
} from './section-registry';

export const HOMEPAGE_SLUG = 'home';
const PREVIEW_TTL_SECONDS = 30 * 60;

export type SnapshotSection = {
  id: string;
  name: string;
  title: string | null;
  subtitle: string | null;
  type: string;
  config: SectionConfig;
  sortOrder: number;
  isActive: boolean;
  showOnDesktop: boolean;
  showOnMobile: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

export type HomepageSnapshot = {
  sections: SnapshotSection[];
  seo: HomepageSeo;
  settings: HomepageSettings;
};

type Tx = Prisma.TransactionClient;

const json = (value: unknown) => value as Prisma.InputJsonValue;
const inOrder = { sortOrder: 'asc' as const };

/** The page visitors see before anything has been published. */
export function defaultSnapshot(
  categories: { id: string; name: string; slug: string }[],
): HomepageSnapshot {
  return {
    seo: validateWith(seoSchema, DEFAULT_SEO),
    settings: validateWith(settingsSchema, DEFAULT_SETTINGS),
    sections: buildDefaultSections(categories).map((section, index) => ({
      id: `default-${index}`,
      name: section.name,
      title: section.title ?? null,
      subtitle: section.subtitle ?? null,
      type: section.type,
      config: validateSectionConfig(section.type, section.config),
      sortOrder: index,
      isActive: true,
      showOnDesktop: true,
      showOnMobile: true,
      startsAt: null,
      endsAt: null,
    })),
  };
}

@Injectable()
export class HomepageAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async getHomepage() {
    const homepage = await this.ensureHomepage();
    const [draft, active] = await Promise.all([
      this.draftSnapshot(this.prisma, homepage),
      homepage.activeRevisionId
        ? this.prisma.homepageRevision.findUnique({
            where: { id: homepage.activeRevisionId },
          })
        : null,
    ]);
    return {
      id: homepage.id,
      name: homepage.name,
      slug: homepage.slug,
      seo: draft.seo,
      settings: draft.settings,
      updatedAt: homepage.updatedAt,
      activeRevision: active && {
        id: active.id,
        version: active.version,
        publishedAt: active.publishedAt,
      },
      hasUnpublishedChanges:
        !active || !isDeepStrictEqual(active.snapshot, draft),
    };
  }

  async updateHomepage(dto: UpdateHomepageDto, adminUserId: string) {
    const homepage = await this.ensureHomepage();
    await this.prisma.homepage.update({
      where: { id: homepage.id },
      data: {
        seo: dto.seo && json(validateWith(seoSchema, dto.seo)),
        settings:
          dto.settings && json(validateWith(settingsSchema, dto.settings)),
      },
    });
    await this.log(adminUserId, 'HOMEPAGE_UPDATED', homepage.id, {
      fields: Object.keys(dto),
    });
    return this.getHomepage();
  }

  async listSections(): Promise<HomepageSection[]> {
    const homepage = await this.ensureHomepage();
    return this.prisma.homepageSection.findMany({
      where: { homepageId: homepage.id },
      orderBy: inOrder,
    });
  }

  async createSection(
    dto: CreateSectionDto,
    adminUserId: string,
  ): Promise<HomepageSection> {
    const homepage = await this.ensureHomepage();
    const config = await this.checkConfig(dto.type, dto.config);
    this.assertDates(dto.startsAt, dto.endsAt);
    const last = await this.prisma.homepageSection.aggregate({
      where: { homepageId: homepage.id },
      _max: { sortOrder: true },
    });
    const section = await this.prisma.homepageSection.create({
      data: {
        ...this.toData(dto),
        homepageId: homepage.id,
        type: dto.type,
        name: dto.name?.trim() || dto.title?.trim() || dto.type,
        config: json(config),
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await this.log(adminUserId, 'HOMEPAGE_SECTION_CREATED', section.id, {
      type: section.type,
    });
    return section;
  }

  async updateSection(
    id: string,
    dto: UpdateSectionDto,
    adminUserId: string,
  ): Promise<HomepageSection> {
    const existing = await this.getSection(id);
    this.assertDates(
      dto.startsAt === undefined ? existing.startsAt : dto.startsAt,
      dto.endsAt === undefined ? existing.endsAt : dto.endsAt,
    );
    const section = await this.prisma.homepageSection.update({
      where: { id },
      data: {
        ...this.toData(dto),
        name: dto.name?.trim() || undefined,
        config:
          dto.config && json(await this.checkConfig(existing.type, dto.config)),
      },
    });
    await this.log(adminUserId, 'HOMEPAGE_SECTION_UPDATED', id, {
      fields: Object.keys(dto),
    });
    return section;
  }

  async duplicateSection(
    id: string,
    adminUserId: string,
  ): Promise<HomepageSection> {
    const source = await this.getSection(id);
    const copy = await this.prisma.$transaction(async (tx) => {
      await tx.homepageSection.updateMany({
        where: {
          homepageId: source.homepageId,
          sortOrder: { gt: source.sortOrder },
        },
        data: { sortOrder: { increment: 1 } },
      });
      return tx.homepageSection.create({
        data: {
          homepageId: source.homepageId,
          name: `${source.name} (kopya)`.slice(0, 200),
          title: source.title,
          subtitle: source.subtitle,
          type: source.type,
          config: json(source.config),
          sortOrder: source.sortOrder + 1,
          isActive: source.isActive,
          showOnDesktop: source.showOnDesktop,
          showOnMobile: source.showOnMobile,
          startsAt: source.startsAt,
          endsAt: source.endsAt,
        },
      });
    });
    await this.log(adminUserId, 'HOMEPAGE_SECTION_CREATED', copy.id, {
      copiedFrom: id,
    });
    return copy;
  }

  async deleteSection(
    id: string,
    adminUserId: string,
  ): Promise<{ success: true }> {
    const section = await this.getSection(id);
    await this.prisma.homepageSection.delete({ where: { id } });
    await this.log(adminUserId, 'HOMEPAGE_SECTION_DELETED', id, {
      type: section.type,
      name: section.name,
    });
    return { success: true };
  }

  async reorderSections(
    ids: string[],
    adminUserId: string,
  ): Promise<HomepageSection[]> {
    const current = await this.listSections();
    const known = new Set(current.map((section) => section.id));
    if (ids.length !== known.size || ids.some((id) => !known.has(id))) {
      throw new BadRequestException(
        'Bölüm listesi değişmiş. Sayfayı yenileyip tekrar deneyin.',
      );
    }
    await this.prisma.$transaction(
      ids.map((id, sortOrder) =>
        this.prisma.homepageSection.update({
          where: { id },
          data: { sortOrder },
        }),
      ),
    );
    await this.log(
      adminUserId,
      'HOMEPAGE_SECTIONS_REORDERED',
      current[0]?.homepageId ?? null,
    );
    return this.listSections();
  }

  /** Stores the current draft as a named restore point; visitors are unaffected. */
  async saveDraft(adminUserId: string) {
    const homepage = await this.ensureHomepage();
    const revision = await this.prisma.$transaction((tx) =>
      this.createRevision(tx, homepage.id, HomepageRevisionStatus.DRAFT, null),
    );
    await this.log(adminUserId, 'HOMEPAGE_DRAFT_SAVED', revision.id, {
      version: revision.version,
    });
    return this.toRevision(revision);
  }

  async publish(adminUserId: string) {
    const homepage = await this.ensureHomepage();
    const revision = await this.prisma.$transaction((tx) =>
      this.publishDraft(tx, homepage.id, adminUserId),
    );
    await this.log(adminUserId, 'HOMEPAGE_PUBLISHED', revision.id, {
      version: revision.version,
    });
    return this.toRevision(revision);
  }

  async listRevisions() {
    const homepage = await this.ensureHomepage();
    const revisions = await this.prisma.homepageRevision.findMany({
      where: { homepageId: homepage.id },
      orderBy: { version: 'desc' },
      take: 100,
    });
    const publishers = await this.prisma.user.findMany({
      where: {
        id: { in: revisions.flatMap((r) => r.publishedBy ?? []) },
      },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(
      publishers.map((u) => [u.id, `${u.firstName} ${u.lastName}`]),
    );
    return revisions.map((revision) => ({
      ...this.toRevision(revision),
      publishedByName: names.get(revision.publishedBy ?? '') ?? null,
    }));
  }

  /** Replaces the draft with a stored revision and optionally publishes it. */
  async restoreRevision(id: string, publish: boolean, adminUserId: string) {
    const homepage = await this.ensureHomepage();
    const revision = await this.prisma.homepageRevision.findFirst({
      where: { id, homepageId: homepage.id },
    });
    if (!revision) {
      throw new NotFoundException('Sürüm bulunamadı');
    }
    const snapshot = revision.snapshot as unknown as HomepageSnapshot;

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, homepage.id);
      await tx.homepageSection.deleteMany({
        where: { homepageId: homepage.id },
      });
      await tx.homepageSection.createMany({
        data: snapshot.sections.map((section) => ({
          ...section,
          config: json(section.config),
          homepageId: homepage.id,
        })),
      });
      await tx.homepage.update({
        where: { id: homepage.id },
        data: { seo: json(snapshot.seo), settings: json(snapshot.settings) },
      });
      if (publish) await this.publishDraft(tx, homepage.id, adminUserId);
    });
    await this.log(adminUserId, 'HOMEPAGE_REVISION_RESTORED', id, {
      version: revision.version,
      published: publish,
    });
    return this.getHomepage();
  }

  async createPreviewToken(): Promise<{ token: string; expiresIn: number }> {
    return {
      token: await this.jwt.signAsync(
        { purpose: 'homepage-preview' },
        { secret: this.previewSecret(), expiresIn: PREVIEW_TTL_SECONDS },
      ),
      expiresIn: PREVIEW_TTL_SECONDS,
    };
  }

  /** Draft content for a valid preview token; anything else looks like a missing page. */
  async getPreviewSnapshot(token: string): Promise<HomepageSnapshot> {
    try {
      await this.jwt.verifyAsync(token, { secret: this.previewSecret() });
    } catch {
      throw new NotFoundException('Önizleme bağlantısının süresi dolmuş');
    }
    return this.draftSnapshot(this.prisma, await this.ensureHomepage());
  }

  /** Not the access secret itself, so a preview token can never pass as a login. */
  private previewSecret(): string {
    return `${this.config.get('JWT_ACCESS_SECRET', { infer: true })}:homepage-preview`;
  }

  private async ensureHomepage(): Promise<Homepage> {
    const where = { slug: HOMEPAGE_SLUG };
    const existing = await this.prisma.homepage.findUnique({ where });
    if (existing) return existing;

    const starter = defaultSnapshot(
      await this.prisma.category.findMany({ where: { active: true } }),
    );
    try {
      return await this.prisma.homepage.create({
        data: {
          name: 'Ana Sayfa',
          slug: HOMEPAGE_SLUG,
          seo: json(starter.seo),
          settings: json(starter.settings),
          sections: {
            create: starter.sections.map((section) => ({
              ...section,
              id: undefined,
              config: json(section.config),
            })),
          },
        },
      });
    } catch (error) {
      // Two admins opened the builder for the first time at once.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.prisma.homepage.findUniqueOrThrow({ where });
      }
      throw error;
    }
  }

  private async getSection(id: string): Promise<HomepageSection> {
    const section = await this.prisma.homepageSection.findUnique({
      where: { id },
    });
    if (!section) {
      throw new NotFoundException('Bölüm bulunamadı');
    }
    return section;
  }

  /** Schema check plus existence of every referenced catalog record. */
  private async checkConfig(
    type: string,
    raw: unknown,
  ): Promise<SectionConfig> {
    const config = validateSectionConfig(type, raw);
    const refs = collectRefs(config);
    const where = (ids: string[]) => ({ where: { id: { in: ids } } });
    const found = await this.prisma.$transaction([
      this.prisma.product.count(where(refs.product)),
      this.prisma.category.count(where(refs.category)),
      this.prisma.brand.count(where(refs.brand)),
      this.prisma.banner.count(where(refs.banner)),
      this.prisma.campaign.count(where(refs.campaign)),
    ]);
    const labels = ['ürün', 'kategori', 'marka', 'banner', 'kampanya'];
    const missing = Object.values(refs).flatMap((ids, index) =>
      new Set(ids).size === found[index] ? [] : labels[index],
    );
    if (missing.length) {
      throw new BadRequestException(
        `Seçilen kayıtlardan bazıları artık yok: ${missing.join(', ')}`,
      );
    }
    return config;
  }

  private assertDates(
    startsAt?: string | Date | null,
    endsAt?: string | Date | null,
  ): void {
    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      throw new BadRequestException(
        'Bitiş tarihi başlangıç tarihinden sonra olmalı',
      );
    }
  }

  private toData(dto: UpdateSectionDto) {
    const date = (value?: string | null) => value && new Date(value);
    return {
      title: dto.title,
      subtitle: dto.subtitle,
      isActive: dto.isActive,
      showOnDesktop: dto.showOnDesktop,
      showOnMobile: dto.showOnMobile,
      startsAt: date(dto.startsAt),
      endsAt: date(dto.endsAt),
    };
  }

  private async draftSnapshot(
    db: Tx,
    homepage: Pick<Homepage, 'id' | 'seo' | 'settings'>,
  ): Promise<HomepageSnapshot> {
    const sections = await db.homepageSection.findMany({
      where: { homepageId: homepage.id },
      orderBy: inOrder,
    });
    return {
      // Re-validated so fields added after the row was saved get their defaults.
      seo: validateWith(seoSchema, homepage.seo),
      settings: validateWith(settingsSchema, homepage.settings),
      sections: sections.map((section, index) => ({
        id: section.id,
        name: section.name,
        title: section.title,
        subtitle: section.subtitle,
        type: section.type,
        config: section.config as SectionConfig,
        sortOrder: index,
        isActive: section.isActive,
        showOnDesktop: section.showOnDesktop,
        showOnMobile: section.showOnMobile,
        startsAt: section.startsAt?.toISOString() ?? null,
        endsAt: section.endsAt?.toISOString() ?? null,
      })),
    };
  }

  /** Serializes publish/restore/draft so versions and activeRevision never race. */
  private async lock(tx: Tx, homepageId: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM homepages WHERE id = ${homepageId}::uuid FOR UPDATE`;
  }

  private async publishDraft(tx: Tx, homepageId: string, adminUserId: string) {
    await this.lock(tx, homepageId);
    await tx.homepageRevision.updateMany({
      where: { homepageId, status: HomepageRevisionStatus.PUBLISHED },
      data: { status: HomepageRevisionStatus.ARCHIVED },
    });
    const revision = await this.createRevision(
      tx,
      homepageId,
      HomepageRevisionStatus.PUBLISHED,
      adminUserId,
    );
    const { sections } = revision.snapshot as unknown as HomepageSnapshot;
    if (!sections.some((section) => section.isActive)) {
      throw new BadRequestException(
        'Yayınlamak için en az bir aktif bölüm gerekli',
      );
    }
    await tx.homepage.update({
      where: { id: homepageId },
      data: { activeRevisionId: revision.id },
    });
    return revision;
  }

  private async createRevision(
    tx: Tx,
    homepageId: string,
    status: HomepageRevisionStatus,
    publishedBy: string | null,
  ) {
    await this.lock(tx, homepageId);
    const homepage = await tx.homepage.findUniqueOrThrow({
      where: { id: homepageId },
    });
    const last = await tx.homepageRevision.aggregate({
      where: { homepageId },
      _max: { version: true },
    });
    return tx.homepageRevision.create({
      data: {
        homepageId,
        version: (last._max.version ?? 0) + 1,
        status,
        snapshot: json(await this.draftSnapshot(tx, homepage)),
        publishedAt: publishedBy ? new Date() : null,
        publishedBy,
      },
    });
  }

  private toRevision(revision: {
    id: string;
    version: number;
    status: HomepageRevisionStatus;
    snapshot: Prisma.JsonValue;
    publishedAt: Date | null;
    publishedBy: string | null;
    createdAt: Date;
  }) {
    const { snapshot, ...rest } = revision;
    return {
      ...rest,
      sectionCount: (snapshot as unknown as HomepageSnapshot).sections.length,
    };
  }

  private log(
    adminUserId: string,
    action: string,
    entityId: string | null,
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    return this.audit.log({
      adminUserId,
      action,
      entityType: 'Homepage',
      entityId,
      metadata,
    });
  }
}
