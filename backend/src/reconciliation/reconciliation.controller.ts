import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  Roles,
  RolesGuard,
  UserRole,
  type AuthenticatedUser,
} from '../auth';
import { UploadSettlementDto } from './dto/reconciliation.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Authentication required.' })
@ApiForbiddenResponse({ description: 'SUPPORT or ADMIN role required.' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPPORT, UserRole.ADMIN)
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('upload')
  @ApiOperation({
    summary: 'Upload a biller settlement file and get the difference report',
  })
  @ApiCreatedResponse({ description: 'Run saved; differences returned.' })
  @ApiBadRequestResponse({ description: 'Settlement file is malformed.' })
  upload(
    @Body() input: UploadSettlementDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reconciliation.reconcile(input, user.userId);
  }

  @Get('runs')
  @ApiOperation({ summary: 'List recent reconciliation runs' })
  @ApiOkResponse({ description: 'Runs returned, newest first.' })
  listRuns() {
    return this.reconciliation.listRuns();
  }

  @Get('runs/:runId')
  @ApiOperation({ summary: 'Get one run with its difference report' })
  @ApiOkResponse({ description: 'Run and differences returned.' })
  @ApiNotFoundResponse({ description: 'Run not found.' })
  getRun(@Param('runId') runId: string) {
    return this.reconciliation.getRun(runId);
  }
}
