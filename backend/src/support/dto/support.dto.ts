import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const PAYMENT_STATUSES = [
  'INITIATED',
  'FUNDS_HELD',
  'SENT_TO_BILLER',
  'COMPLETED',
  'FAILED',
  'UNKNOWN',
  'REJECTED',
  'REFUNDED',
];

export class SearchPaymentsDto {
  @ApiPropertyOptional({ description: 'Exact payment reference' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  reference?: string;

  @ApiPropertyOptional({ description: 'Customer user id' })
  @IsOptional()
  @Matches(/^\d+$/)
  customerId?: string;

  @ApiPropertyOptional({ enum: PAYMENT_STATUSES })
  @IsOptional()
  @IsIn(PAYMENT_STATUSES)
  status?: string;

  @ApiPropertyOptional({ example: '2026-12-01T00:00:00Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class BlockAccountDto {
  @ApiProperty({ example: 'Suspected account takeover' })
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional({
    description: 'Block until this time. Omit for an indefinite block.',
    example: '2026-12-31T00:00:00Z',
  })
  @IsOptional()
  @IsISO8601()
  until?: string;
}

export class UnblockAccountDto {
  @ApiProperty({ example: 'Identity confirmed by phone' })
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  reason!: string;
}
