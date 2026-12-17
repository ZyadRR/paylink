import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { JwtAuthGuard, Roles, RolesGuard, UserRole } from '../auth';
import { AccountsService } from './accounts.service';
import { UpgradeVerificationDto } from './dto/upgrade-verification.dto';

@ApiTags('Accounts')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPPORT, UserRole.ADMIN)
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Patch(':userId/verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approve a customer verification upgrade' })
  @ApiOkResponse({ description: 'Account verification level is VERIFIED.' })
  @ApiNotFoundResponse({ description: 'Account not found.' })
  @ApiUnauthorizedResponse({ description: 'Authentication required.' })
  upgradeVerification(
    @Param('userId') userId: string,
    @Body() input: UpgradeVerificationDto,
  ) {
    void input;
    return this.accounts.upgradeToVerified(userId);
  }
}
