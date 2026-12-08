import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class FeeTierInputDto {
  @ApiProperty({
    example: '200.00',
    nullable: true,
    type: String,
    description: 'Upper bound for this tier, or null for the catch-all top tier.',
  })
  @ValidateIf((_, value: unknown) => value !== null)
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  upToAmount!: string | null;

  @ApiProperty({ example: '2.00', type: String })
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  feeAmount!: string;
}

export class UpdateFeeRuleDto {
  @ApiPropertyOptional({ example: '3.00', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  fixedAmount?: string;

  @ApiPropertyOptional({ example: '0.0200', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,4})?$/)
  percentage?: string;

  @ApiPropertyOptional({ example: '1.50', type: String })
  @IsOptional()
  @IsString()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  minimumAmount?: string;

  @ApiPropertyOptional({ type: [FeeTierInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => FeeTierInputDto)
  tiers?: FeeTierInputDto[];

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ example: 'Q2 tariff adjustment', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
