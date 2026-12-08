import { ApiProperty } from '@nestjs/swagger';
import { Equals } from 'class-validator';

export class UpgradeVerificationDto {
  @ApiProperty({ enum: ['VERIFIED'], example: 'VERIFIED' })
  @Equals('VERIFIED')
  verificationLevel!: 'VERIFIED';
}
