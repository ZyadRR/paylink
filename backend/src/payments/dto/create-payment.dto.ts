import { IsNotEmpty, IsString, MaxLength, IsOptional } from 'class-validator';
export class CreatePaymentDto {
  @IsString() @IsNotEmpty() @MaxLength(40) billerCode!: string;
  @IsString() @IsNotEmpty() @MaxLength(40) serviceCode!: string;
  @IsString() @IsNotEmpty() @MaxLength(120) accountReference!: string;
  @IsOptional() @IsString() @MaxLength(128) customerId?: string;
}
