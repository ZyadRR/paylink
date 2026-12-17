import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { BillerAdapter, BillInquiryInput, BillInquiryResult, BillerPaymentInput, BillerPaymentResult, BillerStatusResult } from '../../payments/ports/biller-adapter.port';
@Injectable()
export class ElectroCoAdapter implements BillerAdapter {
  private url() { return process.env.ELECTROCO_BASE_URL ?? 'http://localhost:4001'; }
  private async request(path: string, body: unknown) {
    const raw = JSON.stringify(body);
    const secret = process.env.ELECTROCO_HMAC_SECRET ?? 'local-electroco-secret';
    const signature = createHmac('sha256', secret).update(raw).digest('hex');
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(`${this.url()}${path}`, { method:'POST', headers:{'content-type':'application/json','x-signature':signature}, body:raw, signal:controller.signal });
      if (!response.ok) throw new Error(`ElectroCo HTTP ${response.status}`);
      return await response.json() as Record<string, unknown>;
    } catch (e) { throw new ServiceUnavailableException(e instanceof Error ? e.message : 'ElectroCo unavailable'); }
    finally { clearTimeout(timer); }
  }
  async inquiry(input: BillInquiryInput): Promise<BillInquiryResult> {
    const r = await this.request('/v2/inquiry', input);
    const piasters = Number(r.amountPiasters ?? 0);
    if (!Number.isSafeInteger(piasters) || piasters <= 0) throw new ServiceUnavailableException('Invalid ElectroCo amount');
    return { billerReference:String(r.reference ?? r.billerReference ?? ''), amount:(piasters/100).toFixed(2), currency:'EGP' };
  }
  async pay(input: BillerPaymentInput): Promise<BillerPaymentResult> {
    const r = await this.request('/v2/pay', { ...input, amountPiasters:Math.round(Number(input.amount)*100) });
    if (r.status === 'FAILED') return { outcome:'FAILED', reasonCode:String(r.code ?? 'BILLER_FAILED'), message:String(r.message ?? 'Payment failed') };
    return { outcome:'PAID', billerTransactionId:String(r.transactionId ?? input.paymentReference) };
  }
  async queryStatus(paymentReference: string): Promise<BillerStatusResult> {
    const r = await this.request('/v2/status', { paymentReference });
    if (r.status === 'PENDING') return { outcome:'PENDING' };
    if (r.status === 'FAILED') return { outcome:'FAILED', reasonCode:String(r.code ?? 'BILLER_FAILED'), message:String(r.message ?? 'Payment failed') };
    return { outcome:'PAID', billerTransactionId:String(r.transactionId ?? paymentReference) };
  }
}
