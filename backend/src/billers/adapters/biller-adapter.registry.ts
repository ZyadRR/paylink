import { Injectable, NotFoundException } from '@nestjs/common';
import { BillerAdapter } from '../../payments/ports/biller-adapter.port';
import { ElectroCoAdapter } from './electroco.adapter';
import { AquaCoAdapter } from './aquaco.adapter';
import { TopUpNetAdapter } from './topupnet.adapter';
@Injectable()
export class BillerAdapterRegistry {
  private readonly adapters = new Map<string, BillerAdapter>();
  constructor(electro: ElectroCoAdapter, aqua: AquaCoAdapter, topup: TopUpNetAdapter) {
    this.register('ELECTROCO', electro); this.register('AQUACO', aqua); this.register('TOPUPNET', topup);
  }
  register(code: string, adapter: BillerAdapter) { this.adapters.set(code.trim().toUpperCase(), adapter); }
  get(code: string): BillerAdapter {
    const adapter = this.adapters.get(code.trim().toUpperCase());
    if (!adapter) throw new NotFoundException(`No adapter registered for biller ${code}`);
    return adapter;
  }
}
