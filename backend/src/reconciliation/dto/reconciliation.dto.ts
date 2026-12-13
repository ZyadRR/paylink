import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsString, MaxLength } from 'class-validator';

export class UploadSettlementDto {
  @ApiProperty({ example: 'ELECTROCO' })
  @IsString()
  @MaxLength(40)
  billerCode!: string;

  @ApiProperty({
    description:
      'CSV text. Header: payment_reference,biller_transaction_id,amount,status',
    example:
      'payment_reference,biller_transaction_id,amount,status\nPAY-1,TX-1,100.00,PAID',
  })
  @IsString()
  @MaxLength(5_000_000)
  csv!: string;

  @ApiPropertyOptional({ example: 'electroco-2026-12-12.csv' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  fileName?: string;

  @ApiPropertyOptional({ example: '2026-12-12T00:00:00Z' })
  @IsOptional()
  @IsISO8601()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-12T23:59:59Z' })
  @IsOptional()
  @IsISO8601()
  to?: string;
}
