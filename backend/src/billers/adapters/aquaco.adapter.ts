import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { BillerAdapter, BillInquiryInput, BillInquiryResult, BillerPaymentInput, BillerPaymentResult, BillerStatusResult } from '../../payments/ports/biller-adapter.port';
@Injectable()
export class AquaCoAdapter implements BillerAdapter {
  private url() { return process.env.AQUACO_BASE_URL ?? 'http://localhost:4002/soap'; }
  private escape(value: string) { return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;'); }
  private async call(action: string, fields: Record<string,string>): Promise<string> {
    const body = Object.entries(fields).map(([k,v]) => `<${k}>${this.escape(v)}</${k}>`).join('');
    const xml = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${action}>${body}</${action}></soap:Body></soap:Envelope>`;
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(this.url(), { method:'POST', headers:{'content-type':'text/xml; charset=utf-8','SOAPAction':action}, body:xml, signal:controller.signal });
      const text = await response.text();
      if (!response.ok || /<Fault\b/i.test(text)) throw new Error('AquaCo SOAP fault or HTTP error');
      return text;
    } catch (e) { throw new ServiceUnavailableException(e instanceof Error ? e.message : 'AquaCo unavailable'); }
    finally { clearTimeout(timer); }
  }
  private tag(xml:string, name:string) { return xml.match(new RegExp(`<${name}>([^<]*)</${name}>`,'i'))?.[1] ?? ''; }
  async inquiry(input:BillInquiryInput):Promise<BillInquiryResult> { const x=await this.call('Inquiry',input as unknown as Record<string,string>); return { billerReference:this.tag(x,'BillerReference'), amount:this.tag(x,'Amount'), currency:'EGP' }; }
  async pay(input:BillerPaymentInput):Promise<BillerPaymentResult> { const x=await this.call('Payment',input as unknown as Record<string,string>); if(this.tag(x,'Status')==='FAILED') return {outcome:'FAILED',reasonCode:this.tag(x,'Code')||'AQUACO_FAILED',message:this.tag(x,'Message')||'Payment failed'}; return {outcome:'PAID',billerTransactionId:this.tag(x,'TransactionId')||input.paymentReference}; }
  async queryStatus(ref:string):Promise<BillerStatusResult> { const x=await this.call('Status',{PaymentReference:ref}); const s=this.tag(x,'Status'); if(s==='PENDING')return {outcome:'PENDING'}; if(s==='FAILED')return {outcome:'FAILED',reasonCode:this.tag(x,'Code')||'AQUACO_FAILED',message:this.tag(x,'Message')||'Payment failed'}; return {outcome:'PAID',billerTransactionId:this.tag(x,'TransactionId')||ref}; }
}
