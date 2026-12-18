import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Repository } from 'typeorm';
import { Payment } from '../payments/entities/payment.entity';
import { PaymentStatus } from '../payments/payment-status.enum';
import { PAYMENT_EVENT_PUBLISHER, type PaymentEventPublisher } from '../payments/payment-events';
import { WalletService } from '../wallet/wallet.service';
import { TopUpNetCallbackEvent } from './entities/topupnet-callback.entity';
@Injectable()
export class TopUpNetCallbackService {
 constructor(@InjectRepository(TopUpNetCallbackEvent) private readonly events:Repository<TopUpNetCallbackEvent>, @InjectRepository(Payment) private readonly payments:Repository<Payment>, private readonly wallet:WalletService, @Optional() @Inject(PAYMENT_EVENT_PUBLISHER) private readonly publisher?:PaymentEventPublisher) {}
 async receive(body:{eventId:string;paymentId:string;billerReference:string;status:'COMPLETED'|'FAILED'}, signature?:string, rawBody?:Buffer) {
  if(!body?.eventId||!body.paymentId||!body.billerReference||!['COMPLETED','FAILED'].includes(body.status)) throw new BadRequestException('Invalid callback payload');
  const secret=process.env.TOPUPNET_CALLBACK_SECRET;
  if(secret){const expected=createHmac('sha256',secret).update(rawBody ?? JSON.stringify(body)).digest('hex');const a=Buffer.from(expected);const b=Buffer.from(signature??'');if(a.length!==b.length||!timingSafeEqual(a,b))throw new UnauthorizedException('Invalid callback signature');}
  const payment=await this.payments.findOne({where:{paymentId:body.paymentId}});
  if(!payment)throw new NotFoundException('Payment not found');
  if(payment.billerCode!=='TOPUPNET'||payment.billerReference!==body.billerReference)throw new ConflictException('Callback does not match payment');
  try { await this.events.insert({eventId:body.eventId,paymentId:payment.paymentId,billerReference:body.billerReference,status:body.status}); }
  catch(e){ if((e as {code?:string})?.code==='23505') return {received:true,duplicate:true}; throw e; }
  if([PaymentStatus.COMPLETED,PaymentStatus.REFUNDED,PaymentStatus.FAILED].includes(payment.status)) return {received:true,duplicate:false,alreadyFinal:true};
  if(payment.status!==PaymentStatus.UNKNOWN && payment.status!==PaymentStatus.SENT_TO_BILLER) throw new ConflictException(`Payment status ${payment.status} cannot accept callback`);
  if(body.status==='COMPLETED'){
    payment.status=PaymentStatus.COMPLETED;
    if(payment.holdId) await this.wallet.charge(payment.holdId,{actorUserId:null,reason:'TopUpNet callback confirmed payment'});
  } else {
    payment.status=PaymentStatus.FAILED;
    payment.failureCode='TOPUPNET_FAILED';
    payment.failureMessage='TopUpNet reported payment failure';
    if(payment.holdId) await this.wallet.release(payment.holdId,{actorUserId:null,reason:'TopUpNet callback confirmed failure'});
    payment.status=PaymentStatus.REFUNDED;
  }
  await this.payments.save(payment);
  if(this.publisher) await this.publisher.publish({type:body.status==='COMPLETED'?'PaymentCompleted':'PaymentFailed',payment});
  return {received:true,duplicate:false,status:payment.status};
 }
}
