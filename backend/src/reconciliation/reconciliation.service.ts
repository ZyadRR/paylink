import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Payment } from '../payments/entities/payment.entity';
import { ReconciliationIssue } from './entities/reconciliation-issue.entity';
import { randomUUID } from 'node:crypto';
@Injectable()
export class ReconciliationService {
 constructor(@InjectRepository(ReconciliationIssue) private readonly issues:Repository<ReconciliationIssue>, @InjectRepository(Payment) private readonly payments:Repository<Payment>) {}
 async importCsv(csv:string) {
  if(typeof csv!=='string'||!csv.trim()) throw new BadRequestException('CSV text is required');
  const lines=csv.trim().split(/\r?\n/); const headers=lines.shift()!.split(',').map(x=>x.trim().toLowerCase());
  const refIndex=headers.indexOf('payment_reference'), providerIndex=headers.indexOf('provider_reference'), amountIndex=headers.indexOf('amount');
  if(refIndex<0||amountIndex<0) throw new BadRequestException('CSV must contain payment_reference and amount columns');
  const batchId=randomUUID(); const created:ReconciliationIssue[]=[];
  for(let i=0;i<lines.length;i++){
   const cols=lines[i].split(',').map(x=>x.trim()); const ref=cols[refIndex]??''; const reported=Number(cols[amountIndex]);
   if(!ref||!Number.isFinite(reported)||reported<=0) { created.push(this.issues.create({batchId,rowNumber:i+2,paymentReference:ref||null,providerReference:providerIndex>=0?cols[providerIndex]??null:null,expectedAmount:null,reportedAmount:Number.isFinite(reported)?reported.toFixed(2):null,status:'INVALID',details:'Missing payment reference or invalid amount',resolvedBy:null})); continue; }
   const payment=await this.payments.findOne({where:{paymentReference:ref}});
   const expected=payment?.totalAmount??null; const match=!!payment&&Number(expected).toFixed(2)===reported.toFixed(2);
   created.push(this.issues.create({batchId,rowNumber:i+2,paymentReference:ref,providerReference:providerIndex>=0?cols[providerIndex]??null:null,expectedAmount:expected,reportedAmount:reported.toFixed(2),status:!payment?'UNMATCHED':match?'MATCHED':'AMOUNT_MISMATCH',details:!payment?'Payment not found':match?null:'Reported amount differs from PayLink total',resolvedBy:null}));
  }
  if(created.length) await this.issues.save(created);
  return {batchId,totalRows:created.length,matched:created.filter(x=>x.status==='MATCHED').length,exceptions:created.filter(x=>x.status!=='MATCHED').length};
 }
 async list(batchId?:string){return this.issues.find({where:batchId?{batchId}:{},order:{createdAt:'DESC',rowNumber:'ASC'}});}
 async resolve(issueId:string, actor:string, note?:string){const issue=await this.issues.findOne({where:{issueId}});if(!issue)throw new NotFoundException('Reconciliation issue not found');if(issue.status==='MATCHED')throw new BadRequestException('Matched row does not need resolution');issue.status='RESOLVED';issue.resolvedBy=actor;issue.details=note?.slice(0,255)??issue.details;return this.issues.save(issue);}
}
