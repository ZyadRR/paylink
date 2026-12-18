import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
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
import {
  BlockAccountDto,
  SearchPaymentsDto,
  UnblockAccountDto,
} from './dto/support.dto';
import { SupportService } from './support.service';

@ApiTags('Support')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Authentication required.' })
@ApiForbiddenResponse({ description: 'SUPPORT or ADMIN role required.' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPPORT, UserRole.ADMIN)
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Get('payments')
  @ApiOperation({
    summary: 'Search payments by reference, customer, status or date',
  })
  @ApiOkResponse({ description: 'Matching payments, newest first.' })
  search(@Query() query: SearchPaymentsDto) {
    return this.support.searchPayments(query);
  }

  @Get('payments/:reference')
  @ApiOperation({
    summary: 'Full history of one payment, including notifications',
  })
  @ApiOkResponse({ description: 'Payment and its notifications.' })
  @ApiNotFoundResponse({ description: 'Payment not found.' })
  history(@Param('reference') reference: string) {
    return this.support.getPaymentHistory(reference);
  }

  @Post('accounts/:userId/block')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Block an account (audited)' })
  @ApiOkResponse({ description: 'Account blocked.' })
  @ApiNotFoundResponse({ description: 'User not found.' })
  @ApiConflictResponse({ description: 'Account is already blocked.' })
  block(
    @Param('userId') userId: string,
    @Body() input: BlockAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.support.blockAccount(userId, input, user.userId);
  }

  @Post('accounts/:userId/unblock')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Unblock an account (audited)' })
  @ApiOkResponse({ description: 'Account unblocked.' })
  @ApiNotFoundResponse({ description: 'User not found.' })
  @ApiConflictResponse({ description: 'Account is not blocked.' })
  unblock(
    @Param('userId') userId: string,
    @Body() input: UnblockAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.support.unblockAccount(userId, input.reason, user.userId);
  }
}
