import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { BillerAdapter, BillInquiryInput, BillInquiryResult, BillerPaymentInput, BillerPaymentResult, BillerStatusResult } from '../../payments/ports/biller-adapter.port';
@Injectable()
export class TopUpNetAdapter implements BillerAdapter {
  private url() { return process.env.TOPUPNET_BASE_URL ?? 'http://localhost:4003'; }
  private async request(path:string, body:unknown) {
    const c=new AbortController(); const t=setTimeout(()=>c.abort(),10000);
    try { const r=await fetch(`${this.url()}${path}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:c.signal}); if(!r.ok)throw new Error(`TopUpNet HTTP ${r.status}`); return await r.json() as Record<string,unknown>; }
    catch(e){throw new ServiceUnavailableException(e instanceof Error?e.message:'TopUpNet unavailable');} finally{clearTimeout(t);}
  }
  async inquiry(i:BillInquiryInput):Promise<BillInquiryResult>{const r=await this.request('/inquiry',i);return {billerReference:String(r.reference??''),amount:String(r.amount??'0'),currency:'EGP'};}
  async pay(i:BillerPaymentInput):Promise<BillerPaymentResult>{const r=await this.request('/pay',i);if(r.status==='FAILED')return {outcome:'FAILED',reasonCode:String(r.code??'TOPUPNET_FAILED'),message:String(r.message??'Payment failed')};return {outcome:'ACCEPTED',billerTransactionId:String(r.transactionId??i.paymentReference)};}
  async queryStatus(ref:string):Promise<BillerStatusResult>{const r=await this.request('/status',{paymentReference:ref});if(r.status==='PENDING')return {outcome:'PENDING'};if(r.status==='FAILED')return {outcome:'FAILED',reasonCode:String(r.code??'TOPUPNET_FAILED'),message:String(r.message??'Payment failed')};return {outcome:'PAID',billerTransactionId:String(r.transactionId??ref)};}
}
