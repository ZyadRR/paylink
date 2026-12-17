import type { ServiceType } from './service-type.enum';

export interface FeeCalculation {
  serviceType: ServiceType;
  fee: string;
  promotion: boolean;
}
