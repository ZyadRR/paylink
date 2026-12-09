import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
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
import {
  CreateRefundRequestDto,
  DecideRefundRequestDto,
} from './dto/refund-request.dto';
import { RefundRequestsService } from './refund-requests.service';

@ApiTags('Refund Requests')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Authentication required.' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('refund-requests')
export class RefundRequestsController {
  constructor(private readonly refundRequests: RefundRequestsService) {}

  @Post()
  @Roles(UserRole.CUSTOMER)
  @ApiOperation({ summary: 'Submit a refund request for a completed payment' })
  @ApiCreatedResponse({ description: 'Refund request recorded as PENDING.' })
  @ApiBadRequestResponse({ description: 'Invalid paymentId or reason.' })
  @ApiForbiddenResponse({ description: 'CUSTOMER role required.' })
  @ApiConflictResponse({
    description: 'An active PENDING or APPROVED refund request already exists.',
  })
  create(
    @Body() input: CreateRefundRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.refundRequests.create(input, user);
  }

  @Get()
  @Roles(UserRole.CUSTOMER, UserRole.SUPPORT, UserRole.ADMIN)
  @ApiOperation({ summary: 'List refund requests (own for CUSTOMER, all for SUPPORT/ADMIN)' })
  @ApiOkResponse({ description: 'Refund requests returned.' })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.refundRequests.list(user);
  }

  @Get(':refundRequestId')
  @Roles(UserRole.CUSTOMER, UserRole.SUPPORT, UserRole.ADMIN)
  @ApiOperation({ summary: 'Get a single refund request' })
  @ApiOkResponse({ description: 'Refund request returned.' })
  @ApiNotFoundResponse({ description: 'Refund request not found.' })
  getById(
    @Param('refundRequestId') refundRequestId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.refundRequests.getById(refundRequestId, user);
  }

  @Patch(':refundRequestId/approve')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SUPPORT, UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve a PENDING refund request (status and audit only)' })
  @ApiOkResponse({ description: 'Refund request marked APPROVED.' })
  @ApiForbiddenResponse({ description: 'SUPPORT or ADMIN role required.' })
  @ApiNotFoundResponse({ description: 'Refund request not found.' })
  @ApiConflictResponse({ description: 'Refund request is already decided.' })
  approve(
    @Param('refundRequestId') refundRequestId: string,
    @Body() input: DecideRefundRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.refundRequests.approve(refundRequestId, input, user);
  }

  @Patch(':refundRequestId/reject')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.SUPPORT, UserRole.ADMIN)
  @ApiOperation({ summary: 'Reject a PENDING refund request (status and audit only)' })
  @ApiOkResponse({ description: 'Refund request marked REJECTED.' })
  @ApiForbiddenResponse({ description: 'SUPPORT or ADMIN role required.' })
  @ApiNotFoundResponse({ description: 'Refund request not found.' })
  @ApiConflictResponse({ description: 'Refund request is already decided.' })
  reject(
    @Param('refundRequestId') refundRequestId: string,
    @Body() input: DecideRefundRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.refundRequests.reject(refundRequestId, input, user);
  }
}
