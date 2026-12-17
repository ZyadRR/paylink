import { BillerAdapter } from './biller-adapter.port';
export interface BillerAdapterRegistry {
  get(billerCode: string): BillerAdapter;
}
export const BILLER_ADAPTER_REGISTRY = Symbol('BILLER_ADAPTER_REGISTRY');
