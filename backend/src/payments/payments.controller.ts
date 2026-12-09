import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UserRole } from '../auth/user-role.enum';
import type { AuthenticatedUser } from '../auth/authenticated-user.interface';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { PaymentService } from './payment.service';
interface AuthRequest extends Request {
  user: AuthenticatedUser;
}
@ApiTags('payments')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentService) {}
  @Post('inquiry')
  @ApiOperation({ summary: 'Inquire a bill and calculate its fee' })
  inquiry(
    @Body()
    body: Pick<
      CreatePaymentDto,
      'billerCode' | 'serviceCode' | 'accountReference'
    >,
  ) {
    return this.payments.inquire(body);
  }
  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({
    summary: 'Pay an inquired bill from the authenticated wallet',
  })
  pay(
    @Req() req: AuthRequest,
    @Headers('idempotency-key') key: string,
    @Body() body: CreatePaymentDto,
  ) {
    if (req.user.role === UserRole.AGENT) {
      if (!body.customerId)
        throw new BadRequestException(
          'customerId is required for agent payments',
        );
      return this.payments.pay(body.customerId, key, body, req.user.userId);
    }
    if (req.user.role !== UserRole.CUSTOMER || body.customerId)
      throw new ForbiddenException(
        'Only customers or agents can initiate payments',
      );
    return this.payments.pay(req.user.userId, key, body);
  }
  @Get(':reference')
  @ApiOperation({ summary: 'Get own payment by reference' })
  get(@Req() req: AuthRequest, @Param('reference') reference: string) {
    return this.payments.getByReference(reference, req.user.userId);
  }
}
