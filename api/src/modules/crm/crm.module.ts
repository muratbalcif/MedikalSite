import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { PaymentsModule } from '../payments/payments.module';
import { PurchasingModule } from '../purchasing/purchasing.module';
import { AdminCrmController } from './admin-crm.controller';
import { CrmCareService } from './crm-care.service';
import { CrmCustomersService } from './crm-customers.service';
import { CrmReportsService } from './crm-reports.service';
import { CustomerAccountsService } from './customer-accounts.service';
import { CrmMessagesService } from './messages/crm-messages.service';
import { MessageProviders } from './messages/message-provider';

@Module({
  imports: [
    AdminModule,
    AuditModule,
    AuthModule,
    PaymentsModule,
    PurchasingModule,
  ],
  controllers: [AdminCrmController],
  providers: [
    CrmCareService,
    CrmCustomersService,
    CrmMessagesService,
    CrmReportsService,
    CustomerAccountsService,
    MessageProviders,
  ],
  exports: [CustomerAccountsService],
})
export class CrmModule {}
