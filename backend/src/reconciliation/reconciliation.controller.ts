import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/authenticated-user.interface';
import { ReconciliationService } from './reconciliation.service';
@ApiTags('Reconciliation')
@Controller('reconciliation')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('access-token')
export class ReconciliationController {
 constructor(private readonly service:ReconciliationService){}
 @Post('import') import(@Body() body:{csv:string}){return this.service.importCsv(body.csv);}
 @Get('issues') list(@Query('batchId') batchId?:string){return this.service.list(batchId);}
 @Post('issues/:issueId/resolve') resolve(@Param('issueId') id:string,@CurrentUser() user:AuthenticatedUser,@Body() body:{note?:string}){return this.service.resolve(id,user.userId,body.note);}
}
