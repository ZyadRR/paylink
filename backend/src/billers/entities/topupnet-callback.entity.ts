import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Index } from 'typeorm';
@Entity({name:'topupnet_callback_events'})
@Index('uq_topupnet_callback_event_id',['eventId'],{unique:true})
export class TopUpNetCallbackEvent {
 @PrimaryGeneratedColumn({type:'bigint',name:'callback_id'}) callbackId!:string;
 @Column({name:'event_id',type:'varchar',length:120}) eventId!:string;
 @Column({name:'payment_id',type:'bigint'}) paymentId!:string;
 @Column({name:'biller_reference',type:'varchar',length:120}) billerReference!:string;
 @Column({type:'varchar',length:16}) status!:string;
 @CreateDateColumn({name:'received_at',type:'timestamptz'}) receivedAt!:Date;
}
