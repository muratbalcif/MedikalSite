import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CustomerPaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { Day, Money, Text } from '../../purchasing/dto/purchasing.dto';

export class AllocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  debtId!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  installmentId?: string;

  @Money()
  amount!: string;
}

export class CollectDto {
  @ApiProperty({ format: 'uuid', description: 'Aynı istek bir kez işlenir' })
  @IsUUID()
  requestId!: string;

  @Money()
  amount!: string;

  @ApiProperty({ enum: CustomerPaymentMethod })
  @IsEnum(CustomerPaymentMethod)
  method!: CustomerPaymentMethod;

  @Text(500)
  description?: string;

  @ApiPropertyOptional({
    type: [AllocationDto],
    description:
      'Boş bırakılırsa en eski borçtan başlanır; boş liste hesapta bırakır',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations?: AllocationDto[];
}

export class PosCollectDto extends CollectDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  registerId!: string;
}

export class CreateCustomerPaymentDto extends CollectDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId!: string;

  @ApiProperty({ example: '2027-01-02' })
  @Day()
  paymentDate!: string;
}

export class ReverseDto {
  @ApiProperty()
  @IsString()
  @MinLength(2, { message: 'Gerekçe yazın' })
  @MaxLength(500)
  reason!: string;
}

export class CreatePlanDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  debtId!: string;

  @ApiProperty({ minimum: 1, maximum: 60 })
  @IsInt()
  @Min(1)
  @Max(60)
  count!: number;

  @ApiProperty({ example: '2027-02-01' })
  @Day()
  firstDueDate!: string;
}

export class CrmListDto extends PaginationQueryDto {
  @Text(120)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @Day()
  from?: string;

  @IsOptional()
  @Day()
  to?: string;
}

export class PaymentQueryDto extends CrmListDto {
  @ApiPropertyOptional({ enum: CustomerPaymentMethod })
  @IsOptional()
  @IsEnum(CustomerPaymentMethod)
  method?: CustomerPaymentMethod;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}

export const DEBT_STATES = [
  'open',
  'overdue',
  'upcoming',
  'installments',
] as const;

export class DebtQueryDto extends CrmListDto {
  @ApiPropertyOptional({ enum: DEBT_STATES })
  @IsOptional()
  @IsIn(DEBT_STATES)
  state?: (typeof DEBT_STATES)[number];
}

export class AccountQueryDto extends CrmListDto {
  @ApiPropertyOptional({ enum: ['debtor', 'creditor', 'overdue'] })
  @IsOptional()
  @IsIn(['debtor', 'creditor', 'overdue'])
  state?: 'debtor' | 'creditor' | 'overdue';
}

export class RangeDto {
  @IsOptional()
  @Day()
  from?: string;

  @IsOptional()
  @Day()
  to?: string;
}
