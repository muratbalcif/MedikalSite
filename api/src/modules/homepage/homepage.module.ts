import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BannersModule } from '../banners/banners.module';
import { ProductsModule } from '../products/products.module';
import { AdminHomepageController } from './admin-homepage.controller';
import { HomepageAdminService } from './homepage-admin.service';
import { HomepagePublicService } from './homepage-public.service';
import { HomepageController } from './homepage.controller';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    AuditModule,
    BannersModule,
    ProductsModule,
    JwtModule.register({}),
  ],
  controllers: [HomepageController, AdminHomepageController],
  providers: [HomepageAdminService, HomepagePublicService],
})
export class HomepageModule {}
