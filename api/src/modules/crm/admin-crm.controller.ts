import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { memoryStorage } from 'multer';
import { Permissions } from '../admin/decorators/permissions.decorator';
import { PermissionsGuard } from '../admin/guards/permissions.guard';
import { JwtAccessGuard } from '../auth/guards/jwt-access.guard';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { CrmCareService } from './crm-care.service';
import { CrmCustomersService } from './crm-customers.service';
import { CrmReportsService } from './crm-reports.service';
import { CustomerAccountsService } from './customer-accounts.service';
import {
  AccountQueryDto,
  CreateCustomerPaymentDto,
  CreatePlanDto,
  CrmListDto,
  DebtQueryDto,
  PaymentQueryDto,
  RangeDto,
  ReverseDto,
} from './dto/accounts.dto';
import {
  CompleteFollowUpDto,
  ComposeMessageDto,
  ConsentDto,
  CreateCustomerDto,
  CreateDeviceDto,
  CreateFollowUpDto,
  CreditTermsDto,
  CRM_REPORTS,
  CrmReportQueryDto,
  CrmSettingsDto,
  CustomerQueryDto,
  DeviceQueryDto,
  FollowUpQueryDto,
  MessageQueryDto,
  NoteDto,
  PhoneQueryDto,
  SendMessageDto,
  TemplateDto,
  UpdateCrmCustomerDto,
  UpdateDeviceDto,
  UpdateFollowUpDto,
} from './dto/crm.dto';
import type { CrmReportKind } from './dto/crm.dto';
import { CrmMessagesService } from './messages/crm-messages.service';

type StaffRequest = Request & { user: AuthenticatedUser };
const reportKind = new ParseEnumPipe(
  Object.fromEntries(CRM_REPORTS.map((kind) => [kind, kind])),
);
const id = new ParseUUIDPipe();

@ApiTags('admin-crm')
@ApiBearerAuth('access-token')
@UseGuards(JwtAccessGuard, PermissionsGuard)
@Controller('admin/crm')
export class AdminCrmController {
  constructor(
    private readonly customers: CrmCustomersService,
    private readonly accounts: CustomerAccountsService,
    private readonly care: CrmCareService,
    private readonly reports: CrmReportsService,
    private readonly messages: CrmMessagesService,
  ) {}

  @Get('overview')
  @Permissions('customer.read')
  @ApiOperation({ summary: 'CRM özeti; her bölüm kendi yetkisiyle' })
  overview(@Req() request: StaffRequest) {
    return this.reports.overview(request.user);
  }

  @Get('staff')
  @Permissions('customer.read')
  staff() {
    return this.customers.staff();
  }

  @Get('reports/:kind')
  @Permissions('customer.report')
  report(
    @Param('kind', reportKind) kind: CrmReportKind,
    @Query() query: CrmReportQueryDto,
  ) {
    return this.reports.report(kind, query);
  }

  @Get('reports/:kind/excel')
  @Permissions('customer.report')
  @Header(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  async excel(
    @Param('kind', reportKind) kind: CrmReportKind,
    @Query() query: CrmReportQueryDto,
  ) {
    return new StreamableFile(await this.reports.workbook(kind, query), {
      disposition: `attachment; filename="musteri-${kind}.xlsx"`,
    });
  }

  // Customers

  @Get('customers')
  @Permissions('customer.read')
  @ApiOperation({ summary: 'Ad, telefon, müşteri no veya vergi no ile ara' })
  list(@Query() query: CustomerQueryDto, @Req() request: StaffRequest) {
    return this.customers.list(query, request.user);
  }

  @Get('customers/duplicates')
  @Permissions('customer.read')
  @ApiOperation({ summary: 'Aynı telefonla kayıtlı müşteriler' })
  duplicates(@Query() query: PhoneQueryDto) {
    return this.customers.duplicates(query.phone, query.exceptId);
  }

  @Post('customers')
  @Permissions('customer.update')
  create(@Body() dto: CreateCustomerDto, @Req() request: StaffRequest) {
    return this.customers.create(dto, request.user);
  }

  @Get('customers/:id')
  @Permissions('customer.read')
  get(@Param('id', id) customerId: string) {
    return this.customers.get(customerId);
  }

  @Patch('customers/:id')
  @Permissions('customer.update')
  update(
    @Param('id', id) customerId: string,
    @Body() dto: UpdateCrmCustomerDto,
    @Req() request: StaffRequest,
  ) {
    return this.customers.update(customerId, dto, request.user);
  }

  @Put('customers/:id/credit')
  @Permissions('customer.credit')
  @ApiOperation({ summary: 'Veresiye izni, limit ve vade günü' })
  credit(
    @Param('id', id) customerId: string,
    @Body() dto: CreditTermsDto,
    @Req() request: StaffRequest,
  ) {
    return this.customers.setCredit(customerId, dto, request.user);
  }

  @Post('customers/:id/archive')
  @HttpCode(200)
  @Permissions('customer.archive')
  archive(@Param('id', id) customerId: string, @Req() request: StaffRequest) {
    return this.customers.archive(customerId, true, request.user);
  }

  @Post('customers/:id/unarchive')
  @HttpCode(200)
  @Permissions('customer.archive')
  unarchive(@Param('id', id) customerId: string, @Req() request: StaffRequest) {
    return this.customers.archive(customerId, false, request.user);
  }

  @Get('customers/:id/sales')
  @Permissions('customer.read')
  sales(
    @Param('id', id) customerId: string,
    @Query() query: CrmListDto,
    @Req() request: StaffRequest,
  ) {
    return this.customers.sales(customerId, query, request.user);
  }

  @Get('customers/:id/timeline')
  @Permissions('customer.read')
  timeline(@Param('id', id) customerId: string, @Req() request: StaffRequest) {
    return this.customers.timeline(customerId, request.user);
  }

  @Get('customers/:id/notes')
  @Permissions('customer.followup')
  notes(@Param('id', id) customerId: string) {
    return this.care.notes(customerId);
  }

  @Post('customers/:id/notes')
  @Permissions('customer.followup')
  addNote(
    @Param('id', id) customerId: string,
    @Body() dto: NoteDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.addNote(customerId, dto.text, request.user);
  }

  @Get('customers/:id/documents')
  @Permissions('customer.followup')
  documents(@Param('id', id) customerId: string) {
    return this.care.documents(customerId);
  }

  @Post('customers/:id/documents')
  @Permissions('customer.followup')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  addDocument(
    @Param('id', id) customerId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: StaffRequest,
  ) {
    return this.care.addDocument(customerId, file, request.user);
  }

  @Get('customers/:id/documents/:documentId')
  @Permissions('customer.followup')
  async document(
    @Param('id', id) customerId: string,
    @Param('documentId', id) documentId: string,
    @Req() request: StaffRequest,
  ) {
    const file = await this.care.document(customerId, documentId, request.user);
    return new StreamableFile(file.data, {
      type: file.mimeType,
      // A plain name for old browsers is not needed; the panel sets its own.
      disposition: `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
    });
  }

  @Delete('customers/:id/documents/:documentId')
  @Permissions('customer.followup')
  @ApiOperation({ summary: 'Belgeyi listeden kaldırır; kayıt silinmez' })
  archiveDocument(
    @Param('id', id) customerId: string,
    @Param('documentId', id) documentId: string,
    @Req() request: StaffRequest,
  ) {
    return this.care.archiveDocument(customerId, documentId, request.user);
  }

  // Account

  @Get('accounts')
  @Permissions('customer.statement')
  @ApiOperation({ summary: 'Müşteri bakiyeleri' })
  accountList(@Query() query: AccountQueryDto) {
    return this.accounts.accounts(query);
  }

  @Get('debts')
  @Permissions('customer.statement')
  @ApiOperation({ summary: 'Açık borçlar, gecikenler, taksitler (state ile)' })
  debts(@Query() query: DebtQueryDto) {
    return this.accounts.debts(query);
  }

  @Get('customers/:id/account')
  @Permissions('customer.statement')
  account(@Param('id', id) customerId: string) {
    return this.accounts.summary(customerId);
  }

  @Get('customers/:id/statement')
  @Permissions('customer.statement')
  statement(@Param('id', id) customerId: string, @Query() query: RangeDto) {
    return this.accounts.statement(customerId, query);
  }

  @Get('customers/:id/installments')
  @Permissions('customer.statement')
  installments(@Param('id', id) customerId: string) {
    return this.accounts.plans(customerId);
  }

  @Post('customers/:id/installments')
  @Permissions('customer.credit')
  createPlan(
    @Param('id', id) customerId: string,
    @Body() dto: CreatePlanDto,
    @Req() request: StaffRequest,
  ) {
    return this.accounts.createPlan(customerId, dto, request.user);
  }

  @Post('customers/:id/installments/:debtId/cancel')
  @HttpCode(200)
  @Permissions('customer.credit')
  @ApiOperation({ summary: 'Planı iptal eder; borç kalır' })
  cancelPlan(
    @Param('id', id) customerId: string,
    @Param('debtId', id) debtId: string,
    @Req() request: StaffRequest,
  ) {
    return this.accounts.cancelPlan(customerId, debtId, request.user);
  }

  @Get('payments')
  @Permissions('customer.statement')
  payments(@Query() query: PaymentQueryDto) {
    return this.accounts.payments(query);
  }

  @Post('payments')
  @Permissions('customer.payment')
  @ApiOperation({ summary: 'Tahsilat; aynı requestId bir kez işlenir' })
  collect(@Body() dto: CreateCustomerPaymentDto, @Req() request: StaffRequest) {
    return this.accounts.collect(dto.customerId, dto, request.user);
  }

  @Post('payments/:id/reverse')
  @HttpCode(200)
  @Permissions('customer.credit')
  @ApiOperation({ summary: 'Ters kayıt; tahsilat silinmez' })
  reverse(
    @Param('id', id) paymentId: string,
    @Body() dto: ReverseDto,
    @Req() request: StaffRequest,
  ) {
    return this.accounts.reverse(paymentId, dto.reason, request.user);
  }

  // Devices

  @Get('devices')
  @Permissions('customer.device.read')
  devices(@Query() query: DeviceQueryDto) {
    return this.care.devices(query);
  }

  @Post('customers/:id/devices')
  @Permissions('customer.device.write')
  createDevice(
    @Param('id', id) customerId: string,
    @Body() dto: CreateDeviceDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.createDevice(customerId, dto, request.user);
  }

  @Patch('devices/:id')
  @Permissions('customer.device.write')
  updateDevice(
    @Param('id', id) deviceId: string,
    @Body() dto: UpdateDeviceDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.updateDevice(deviceId, dto, request.user);
  }

  // Follow-ups

  @Get('follow-ups')
  @Permissions('customer.followup')
  followUps(@Query() query: FollowUpQueryDto) {
    return this.care.followUps(query);
  }

  @Get('appointments')
  @Permissions('customer.appointment')
  appointments(@Query() query: FollowUpQueryDto) {
    return this.care.followUps({ ...query, appointment: true });
  }

  @Post('follow-ups')
  @Permissions('customer.followup')
  @ApiOperation({ summary: 'Takip; saat verilirse randevudur' })
  createFollowUp(@Body() dto: CreateFollowUpDto, @Req() request: StaffRequest) {
    return this.care.createFollowUp(dto, request.user);
  }

  @Post('follow-ups/auto')
  @HttpCode(200)
  @Permissions('message.settings.manage')
  @ApiOperation({ summary: 'Hatırlatma görevlerini şimdi oluştur' })
  autoTasks() {
    return this.care.autoTasks(true);
  }

  @Patch('follow-ups/:id')
  @Permissions('customer.followup')
  updateFollowUp(
    @Param('id', id) followUpId: string,
    @Body() dto: UpdateFollowUpDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.updateFollowUp(followUpId, dto, request.user);
  }

  @Get('follow-ups/:id/history')
  @Permissions('customer.followup')
  followUpHistory(@Param('id', id) followUpId: string) {
    return this.care.followUpHistory(followUpId);
  }

  @Post('follow-ups/:id/complete')
  @HttpCode(200)
  @Permissions('customer.followup')
  complete(
    @Param('id', id) followUpId: string,
    @Body() dto: CompleteFollowUpDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.complete(followUpId, dto, request.user);
  }

  @Post('follow-ups/:id/cancel')
  @HttpCode(200)
  @Permissions('customer.followup')
  cancelFollowUp(
    @Param('id', id) followUpId: string,
    @Body() dto: ReverseDto,
    @Req() request: StaffRequest,
  ) {
    return this.care.cancelFollowUp(followUpId, dto.reason, request.user);
  }

  // Messages

  @Get('messages')
  @Permissions('message.read')
  messageList(@Query() query: MessageQueryDto) {
    return this.messages.list(query);
  }

  @Post('messages/preview')
  @HttpCode(200)
  @Permissions('message.send')
  preview(@Body() dto: ComposeMessageDto, @Req() request: StaffRequest) {
    return this.messages.preview(dto, request.user);
  }

  @Post('messages')
  @Permissions('message.send')
  @ApiOperation({ summary: 'Kuyruğa yazar; aynı requestId bir kez işlenir' })
  send(@Body() dto: SendMessageDto, @Req() request: StaffRequest) {
    return this.messages.send(dto, request.user);
  }

  @Post('messages/:id/cancel')
  @HttpCode(200)
  @Permissions('message.send')
  cancelMessage(
    @Param('id', id) messageId: string,
    @Req() request: StaffRequest,
  ) {
    return this.messages.cancel(messageId, request.user);
  }

  @Post('messages/:id/retry')
  @HttpCode(200)
  @Permissions('message.send')
  retryMessage(
    @Param('id', id) messageId: string,
    @Req() request: StaffRequest,
  ) {
    return this.messages.retry(messageId, request.user);
  }

  @Get('message-templates')
  @Permissions('message.read')
  templates() {
    return this.messages.templates();
  }

  @Post('message-templates')
  @Permissions('message.template.manage')
  createTemplate(@Body() dto: TemplateDto, @Req() request: StaffRequest) {
    return this.messages.saveTemplate(null, dto, request.user);
  }

  @Put('message-templates/:id')
  @Permissions('message.template.manage')
  updateTemplate(
    @Param('id', id) templateId: string,
    @Body() dto: TemplateDto,
    @Req() request: StaffRequest,
  ) {
    return this.messages.saveTemplate(templateId, dto, request.user);
  }

  @Get('settings')
  @Permissions('message.read')
  settings() {
    return this.messages.settings();
  }

  @Put('settings')
  @Permissions('message.settings.manage')
  saveSettings(@Body() dto: CrmSettingsDto, @Req() request: StaffRequest) {
    return this.messages.saveSettings(dto, request.user);
  }

  @Get('customers/:id/consents')
  @Permissions('message.read')
  consents(@Param('id', id) customerId: string) {
    return this.messages.consents(customerId);
  }

  @Post('customers/:id/consents')
  @Permissions('message.send')
  setConsent(
    @Param('id', id) customerId: string,
    @Body() dto: ConsentDto,
    @Req() request: StaffRequest,
  ) {
    return this.messages.setConsent(customerId, dto, request.user);
  }
}
