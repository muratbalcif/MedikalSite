import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Customer import without email (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  const suffix = String(Date.now());
  const code = `CR-${suffix}`;
  const phone = `05${suffix.slice(-9)}`;

  const importRows = (rows: object[]) =>
    request(app.getHttpServer())
      .post('/api/v1/admin/customers/import')
      .set('Authorization', `Bearer ${token}`)
      .send({ rows });
  const statuses = async (rows: object[]) =>
    (
      (await importRows(rows).expect(201)).body as {
        results: { status: string; error?: string }[];
      }
    ).results.map((r) => [r.status, r.error]);

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
    const admin = app.get(AdminService);
    await admin.ensureRbacCatalog();
    const credentials = {
      email: `cari.${suffix}@example.com`,
      password: 'Password123!',
    };
    const { user } = await app.get(AuthService).register({
      ...credentials,
      firstName: 'Cari',
      lastName: 'Test',
      userType: UserType.INDIVIDUAL,
    });
    await admin.assignRoleToUser(user.id, AdminRoleCode.SUPER_ADMIN);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send(credentials);
    token = (login.body as { accessToken: string }).accessToken;
  });

  afterAll(() => app.close());

  it('creates the customer once and never queues mail', async () => {
    const row = { firstName: `Örnek ${suffix}`, customerCode: code, phone };
    expect(await statuses([row])).toEqual([['created', undefined]]);
    expect(await statuses([row])).toEqual([['skipped', 'already exists']]);

    const found = await request(app.getHttpServer())
      .get(`/api/v1/admin/customers?search=${phone}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const { items } = found.body as { items: object[] };
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ email: '', phone, status: 'ACTIVE' });
    expect(
      await prisma.emailOutbox.count({
        where: { toEmail: { contains: code.toLowerCase() } },
      }),
    ).toBe(0);
  });

  it('finds a customer by full name, in any letter case', async () => {
    await statuses([
      {
        firstName: 'AYDIN',
        lastName: `YILDIZ${suffix}`,
        customerCode: `${code}-3`,
      },
    ]);
    for (const search of [`AYDIN YILDIZ${suffix}`, `aydın yıldız${suffix}`]) {
      const res = await request(app.getHttpServer())
        .get('/api/v1/admin/customers')
        .query({ search })
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect((res.body as { items: object[] }).items).toHaveLength(1);
    }
  });

  it('skips a phone that is already registered in another format', async () => {
    const spaced = `+90 ${phone.slice(1, 4)} ${phone.slice(4)}`;
    expect(
      await statuses([
        { firstName: 'Aynı', customerCode: `${code}-2`, phone: spaced },
      ]),
    ).toEqual([['skipped', 'phone already exists']]);
  });

  it('needs an email or a code, and still invites real addresses', async () => {
    expect((await statuses([{ firstName: 'Kimliksiz' }]))[0][0]).toBe('error');
    const email = `davet.${suffix}@example.com`;
    await statuses([{ firstName: 'Davet', lastName: 'Edilen', email }]);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.status).toBe('INACTIVE');
    expect(await prisma.emailOutbox.count({ where: { toEmail: email } })).toBe(
      1,
    );
    await importRows([{ firstName: 'X', customerCode: 'a@b' }]).expect(400);
  });
});
