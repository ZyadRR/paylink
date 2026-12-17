import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Biller } from './entities/biller.entity';
import { BillerServiceEntity } from './entities/biller-service.entity';
import { RequiredField } from './entities/required-field.entity';
import { CreateBillerDto } from './dto/create-biller.dto';
@Injectable()
export class BillersService {
  constructor(
    @InjectRepository(Biller) private readonly billers: Repository<Biller>,
    @InjectRepository(BillerServiceEntity) private readonly services: Repository<BillerServiceEntity>,
    @InjectRepository(RequiredField) private readonly fields: Repository<RequiredField>,
  ) {}
  async list() { return this.billers.find({ order: { name: 'ASC' } }); }
  async create(input: CreateBillerDto) {
    const code = input.code.trim().toUpperCase();
    if (await this.billers.findOne({ where: { code } })) throw new ConflictException('Biller code already exists');
    return this.billers.save(this.billers.create({ ...input, code, isActive: input.isActive ?? true, baseUrl: input.baseUrl ?? null }));
  }
  async getServices(billerId: string) {
    const biller = await this.billers.findOne({ where: { billerId } });
    if (!biller) throw new NotFoundException('Biller not found');
    return this.services.find({ where: { billerId, isActive: true }, order: { name: 'ASC' } });
  }
  async addService(billerId: string, input: {code:string;name:string;requiredFields?:Array<{name:string;label:string;fieldType?:string;required?:boolean}>}) {
    const biller = await this.billers.findOne({ where: { billerId } });
    if (!biller) throw new NotFoundException('Biller not found');
    const code = input.code.trim().toUpperCase();
    if (await this.services.findOne({ where: { billerId, code } })) throw new ConflictException('Service code already exists for this biller');
    const service = await this.services.save(this.services.create({ billerId, code, name: input.name.trim(), isActive: true }));
    if (input.requiredFields?.length) await this.fields.save(input.requiredFields.map(f => this.fields.create({ serviceId: service.serviceId, name: f.name, label: f.label, fieldType: f.fieldType ?? 'text', required: f.required ?? true })));
    return { ...service, requiredFields: await this.fields.find({ where: { serviceId: service.serviceId } }) };
  }
  async getService(serviceId: string) {
    const service = await this.services.findOne({ where: { serviceId, isActive: true } });
    if (!service) throw new NotFoundException('Service not found');
    return { ...service, requiredFields: await this.fields.find({ where: { serviceId } }) };
  }
}
