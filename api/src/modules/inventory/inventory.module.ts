import { Module, forwardRef } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AdminInventoryController } from './admin-inventory.controller';
import { AdminStockController } from './admin-stock.controller';
import { AdminWarehousesController } from './admin-warehouses.controller';
import { InventoryService } from './inventory.service';
import { StockAccessService } from './stock-access.service';
import { StockDocumentsService } from './stock-documents.service';
import { StockReportsService } from './stock-reports.service';
import { WarehousesService } from './warehouses.service';

@Module({
  imports: [
    AdminModule,
    AuditModule,
    AuthModule,
    forwardRef(() => NotificationsModule),
  ],
  controllers: [
    AdminInventoryController,
    AdminStockController,
    AdminWarehousesController,
  ],
  providers: [
    InventoryService,
    StockAccessService,
    StockDocumentsService,
    StockReportsService,
    WarehousesService,
  ],
  exports: [InventoryService, StockAccessService, StockDocumentsService],
})
export class InventoryModule {}
