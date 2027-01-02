import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ProductsModule } from '../products/products.module';
import { AdminImportsController } from './admin-imports.controller';
import { AdminExternalProductsController } from './admin-external-products.controller';
import { ExternalProductsService } from './external-products.service';
import { ImportsService } from './imports.service';

@Module({
  imports: [
    AuthModule,
    AdminModule,
    InventoryModule,
    AuditModule,
    ProductsModule,
  ],
  controllers: [AdminImportsController, AdminExternalProductsController],
  providers: [ImportsService, ExternalProductsService],
  exports: [ImportsService],
})
export class ImportsModule {}
