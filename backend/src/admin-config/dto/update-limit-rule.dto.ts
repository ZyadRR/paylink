import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateLimitRuleDto {
  @ApiPropertyOptional({ example: '10000.00', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  dailyLimit?: string;

  @ApiPropertyOptional({ example: '10.00', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  perPaymentMin?: string;

  @ApiPropertyOptional({ example: '15000.00', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  perPaymentMax?: string;

  @ApiPropertyOptional({ example: 'Raise BASIC limit for Ramadan', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
