import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CreateBillerDto } from './dto/create-biller.dto';
import { BillersService } from './billers.service';
@ApiTags('Billers')
@Controller('billers')
export class BillersController {
  constructor(private readonly service: BillersService) {}
  @Get() list() { return this.service.list(); }
  @Get(':billerId/services') services(@Param('billerId') id: string) { return this.service.getServices(id); }
  @Get('services/:serviceId') getService(@Param('serviceId') id: string) { return this.service.getService(id); }  @Post() @UseGuards(JwtAuthGuard) @ApiBearerAuth('access-token') create(@Body() dto: CreateBillerDto) { return this.service.create(dto); }
  @Post(':billerId/services') @UseGuards(JwtAuthGuard) @ApiBearerAuth('access-token') addService(@Param('billerId') id: string, @Body() body: {code:string;name:string;requiredFields?:Array<{name:string;label:string;fieldType?:string;required?:boolean}>}) { return this.service.addService(id, body); }
}
