import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNotEmpty, IsString, Matches } from 'class-validator';
import { TopUpMethod } from '../domain/top-up-method.enum';

export class CreateTopUpDto {
  @ApiProperty({ example: '25.50', type: String, pattern: '^\\d+(?:\\.\\d{1,2})?$' })
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d+(?:\.\d{1,2})?$/)
  amount!: string;

  @ApiProperty({ enum: TopUpMethod, example: TopUpMethod.SIMULATED_CARD })
  @IsEnum(TopUpMethod)
  method!: TopUpMethod;
}
