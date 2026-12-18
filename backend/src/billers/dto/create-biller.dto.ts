import { IsBoolean, IsIn, IsOptional, IsString, Length, IsUrl } from 'class-validator';
export class CreateBillerDto {
  @IsString() @Length(2,40) code!: string;
  @IsString() @Length(2,120) name!: string;
  @IsIn(['REST','SOAP','MOCK']) integrationType!: string;
  @IsOptional() @IsString() @Length(1,255) baseUrl?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
