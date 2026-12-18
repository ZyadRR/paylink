import { Body, Controller, Headers, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { TopUpNetCallbackService } from './topupnet-callback.service';

@Controller('callbacks/topupnet')
export class TopUpNetCallbackController {
  constructor(private readonly service: TopUpNetCallbackService) {}

  @Post()
  receive(
    @Body()
    body: {
      eventId: string;
      paymentId: string;
      billerReference: string;
      status: 'COMPLETED' | 'FAILED';
    },
    @Headers('x-topupnet-signature') signature: string | undefined,
    @Req() req: RawBodyRequest<Request>,
  ) {
    return this.service.receive(body, signature, req.rawBody);
  }
}