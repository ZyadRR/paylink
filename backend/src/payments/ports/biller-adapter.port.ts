export interface BillInquiryInput {
  serviceCode: string;
  accountReference: string;
}
export interface BillInquiryResult {
  billerReference: string;
  amount: string;
  currency: 'EGP';
  metadata?: Record<string, unknown>;
}
export interface BillerPaymentInput {
  paymentReference: string;
  billerReference: string;
  amount: string;
  currency: 'EGP';
}
export type BillerPaymentResult =
  | { outcome: 'PAID'; billerTransactionId: string }
  | { outcome: 'FAILED'; reasonCode: string; message: string }
  | { outcome: 'ACCEPTED'; billerTransactionId: string };
export type BillerStatusResult =
  | { outcome: 'PAID'; billerTransactionId: string }
  | { outcome: 'FAILED'; reasonCode: string; message: string }
  | { outcome: 'PENDING' };
export interface BillerAdapter {
  inquiry(input: BillInquiryInput): Promise<BillInquiryResult>;
  pay(input: BillerPaymentInput): Promise<BillerPaymentResult>;
  queryStatus(paymentReference: string): Promise<BillerStatusResult>;
}
export const BILLER_ADAPTER = Symbol('BILLER_ADAPTER');
