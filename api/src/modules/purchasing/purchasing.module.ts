import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { InventoryModule } from '../inventory/inventory.module';
import { AdminPurchasingController } from './admin-purchasing.controller';
import { AdminSuppliersController } from './admin-suppliers.controller';
import { PurchasesService } from './purchases.service';
import { PurchasingContextService } from './purchasing-context.service';
import { PurchasingReportsService } from './purchasing-reports.service';
import { SupplierPaymentsService } from './supplier-payments.service';
import { SuppliersService } from './suppliers.service';

@Module({
  imports: [AdminModule, AuditModule, AuthModule, InventoryModule],
  controllers: [AdminPurchasingController, AdminSuppliersController],
  providers: [
    PurchasesService,
    PurchasingContextService,
    PurchasingReportsService,
    SupplierPaymentsService,
    SuppliersService,
  ],
  exports: [PurchasingContextService, SupplierPaymentsService],
})
export class PurchasingModule {}
