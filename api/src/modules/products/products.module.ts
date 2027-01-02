import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { StorageModule } from '../storage/storage.module';
import { AdminProductsController } from './admin-products.controller';
import { AdminAttributeTemplatesController } from './admin-attribute-templates.controller';
import { AttributeTemplatesService } from './attribute-templates.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  imports: [
    AdminModule,
    AuthModule,
    InventoryModule,
    PricingModule,
    StorageModule,
    AuditModule,
  ],
  controllers: [
    ProductsController,
    AdminProductsController,
    AdminAttributeTemplatesController,
  ],
  providers: [ProductsService, AttributeTemplatesService],
  exports: [ProductsService, AttributeTemplatesService],
})
export class ProductsModule {}
