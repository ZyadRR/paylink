import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateRefundRequestDto {
  @ApiProperty({ example: '42', type: String })
  @IsString()
  @Matches(/^[1-9]\d*$/)
  paymentId!: string;

  @ApiProperty({ example: 'Biller did not apply credit', maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  reason!: string;
}

export class DecideRefundRequestDto {
  @ApiPropertyOptional({ example: 'Verified with support logs', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string;
}
