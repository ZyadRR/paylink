import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
@Entity({name:'reconciliation_issues'})
@Index('uq_reconciliation_batch_row',['batchId','rowNumber'],{unique:true})
export class ReconciliationIssue {
 @PrimaryGeneratedColumn({type:'bigint',name:'issue_id'}) issueId!:string;
 @Column({name:'batch_id',type:'varchar',length:64}) batchId!:string;
 @Column({name:'row_number',type:'int'}) rowNumber!:number;
 @Column({name:'payment_reference',type:'varchar',length:64,nullable:true}) paymentReference!:string|null;
 @Column({name:'provider_reference',type:'varchar',length:120,nullable:true}) providerReference!:string|null;
 @Column({name:'expected_amount',type:'numeric',precision:12,scale:2,nullable:true}) expectedAmount!:string|null;
 @Column({name:'reported_amount',type:'numeric',precision:12,scale:2,nullable:true}) reportedAmount!:string|null;
 @Column({type:'varchar',length:32}) status!:string;
 @Column({type:'varchar',length:255,nullable:true}) details!:string|null;
 @Column({name:'resolved_by',type:'varchar',length:64,nullable:true}) resolvedBy!:string|null;
 @CreateDateColumn({name:'created_at',type:'timestamptz'}) createdAt!:Date;
 @UpdateDateColumn({name:'updated_at',type:'timestamptz'}) updatedAt!:Date;
}
