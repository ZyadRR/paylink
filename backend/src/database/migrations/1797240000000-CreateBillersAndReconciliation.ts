import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateBillersAndReconciliation1797240000000 implements MigrationInterface {
 name='CreateBillersAndReconciliation1797240000000';
 async up(q:QueryRunner):Promise<void>{
  await q.query(`CREATE TABLE billers (biller_id BIGSERIAL PRIMARY KEY, code VARCHAR(40) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL, "integrationType" VARCHAR(24) NOT NULL, "baseUrl" VARCHAR(255), "isActive" BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await q.query(`CREATE TABLE biller_services (service_id BIGSERIAL PRIMARY KEY, biller_id BIGINT NOT NULL REFERENCES billers(biller_id) ON DELETE CASCADE, code VARCHAR(40) NOT NULL, name VARCHAR(120) NOT NULL, is_active BOOLEAN NOT NULL DEFAULT TRUE, CONSTRAINT uq_biller_services_code UNIQUE(biller_id,code))`);
  await q.query(`CREATE TABLE biller_required_fields (field_id BIGSERIAL PRIMARY KEY, service_id BIGINT NOT NULL REFERENCES biller_services(service_id) ON DELETE CASCADE, name VARCHAR(60) NOT NULL, label VARCHAR(120) NOT NULL, field_type VARCHAR(20) NOT NULL DEFAULT 'text', required BOOLEAN NOT NULL DEFAULT TRUE)`);
  await q.query(`CREATE TABLE topupnet_callback_events (callback_id BIGSERIAL PRIMARY KEY, event_id VARCHAR(120) NOT NULL UNIQUE, payment_id BIGINT NOT NULL REFERENCES payments(payment_id), biller_reference VARCHAR(120) NOT NULL, status VARCHAR(16) NOT NULL, received_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await q.query(`INSERT INTO billers(code,name,"integrationType","baseUrl") VALUES
    ('ELECTROCO','ElectroCo','REST','http://electroco:4001'),
    ('AQUACO','AquaCo','SOAP','http://aquaco:4002/soap'),
    ('TOPUPNET','TopUpNet','REST','http://topupnet:4003')`);
  await q.query(`INSERT INTO biller_services(biller_id,code,name)
    SELECT biller_id, 'ELECTRICITY', 'Electricity' FROM billers WHERE code='ELECTROCO'`);
  await q.query(`INSERT INTO biller_services(biller_id,code,name)
    SELECT biller_id, 'WATER', 'Water' FROM billers WHERE code='AQUACO'`);
  await q.query(`INSERT INTO biller_services(biller_id,code,name)
    SELECT biller_id, 'MOBILE_TOPUP', 'Mobile Top Up' FROM billers WHERE code='TOPUPNET'`);
 }
 async down(q:QueryRunner):Promise<void>{await q.query('DROP TABLE topupnet_callback_events');await q.query('DROP TABLE biller_required_fields');await q.query('DROP TABLE biller_services');await q.query('DROP TABLE billers');}
}
