import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  CurrentUser,
  JwtAuthGuard,
  type AuthenticatedUser,
} from '../auth';
import { CreateTopUpDto } from './dto/create-top-up.dto';
import { TopUpService } from './top-up.service';
import { WalletViewService } from './wallet-view.service';

@ApiTags('Wallets')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('wallets/me')
export class WalletsController {
  constructor(
    private readonly walletView: WalletViewService,
    private readonly topUps: TopUpService,
  ) {}

  @Get('balance')
  @ApiOperation({ summary: 'Get the authenticated user wallet balance' })
  @ApiOkResponse({ description: 'Available, held and total balances.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  getBalance(@CurrentUser() user: AuthenticatedUser) {
    return this.walletView.getBalanceForUser(user.userId);
  }

  @Get('transactions')
  @ApiOperation({ summary: 'Get the authenticated user ledger history' })
  @ApiOkResponse({ description: 'Chronological wallet ledger entries.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  getTransactions(@CurrentUser() user: AuthenticatedUser) {
    return this.walletView.getHistoryForUser(user.userId);
  }

  @Post('top-ups')
  @ApiOperation({ summary: 'Simulate a card top-up for the authenticated user' })
  @ApiCreatedResponse({ description: 'Top-up record and linked ledger credit.' })
  @ApiBadRequestResponse({ description: 'Invalid top-up request or amount.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  simulateTopUp(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: CreateTopUpDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.topUps.simulateForUser(user.userId, {
      amount: input.amount,
      method: input.method,
      idempotencyKey,
    });
  }
}
