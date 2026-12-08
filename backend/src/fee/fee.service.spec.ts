import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { FeePromotionRecord, FeeRulesRepository } from './domain/fee-rules.repository';
import { ServiceType } from './domain/service-type.enum';
import { FeeService } from './fee.service';

const RULE_DATE = new Date('2026-06-15T12:00:00Z');

const rules = {
  ELECTRICITY: {
    ruleId: '1',
    serviceType: ServiceType.ELECTRICITY,
    strategy: 'FIXED',
    fixedAmount: '2.50',
    percentage: null,
    minimumAmount: null,
  },
  WATER: {
    ruleId: '2',
    serviceType: ServiceType.WATER,
    strategy: 'FIXED',
    fixedAmount: '2.50',
    percentage: null,
    minimumAmount: null,
  },
  MOBILE_TOPUP: {
    ruleId: '3',
    serviceType: ServiceType.MOBILE_TOPUP,
    strategy: 'PERCENTAGE_MINIMUM',
    fixedAmount: null,
    percentage: '0.0150',
    minimumAmount: '1.00',
  },
  INTERNET: {
    ruleId: '4',
    serviceType: ServiceType.INTERNET,
    strategy: 'TIERED',
    fixedAmount: null,
    percentage: null,
    minimumAmount: null,
  },
} as const;

const tiers = [
  { upToAmount: '200.00', feeAmount: '2.00' },
  { upToAmount: null, feeAmount: '4.00' },
];

describe('FeeService', () => {
  let service: FeeService;
  let promotion: FeePromotionRecord | null;
  let disabledRule: ServiceType | null;

  function makeRepository(): FeeRulesRepository {
    return {
      async findActiveRule(serviceType) {
        if (disabledRule === serviceType) {
          return null;
        }
        return rules[serviceType] ?? null;
      },
      async findTiers(ruleId) {
        return ruleId === '4' ? [...tiers] : [];
      },
      async findActivePromotion(serviceType, date) {
        if (
          !promotion ||
          promotion.serviceType !== serviceType ||
          !promotion.active
        ) {
          return null;
        }
        const time = date.getTime();
        if (
          time < promotion.startDate.getTime() ||
          time > promotion.endDate.getTime()
        ) {
          return null;
        }
        return promotion;
      },
    };
  }

  beforeEach(() => {
    promotion = null;
    disabledRule = null;
    service = new FeeService(makeRepository());
  });

  async function feeOf(serviceType: ServiceType, amount: string) {
    return service.calculate(serviceType, amount, RULE_DATE);
  }

  it('charges a fixed 2.50 for electricity at 199.99', async () => {
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('charges a fixed 2.50 for electricity at 200.00', async () => {
    await expect(feeOf(ServiceType.ELECTRICITY, '200.00')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('does not apply the internet tier to electricity at 200.01', async () => {
    await expect(feeOf(ServiceType.ELECTRICITY, '200.01')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('charges a fixed 2.50 for water', async () => {
    await expect(feeOf(ServiceType.WATER, '75.00')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('applies the 1.00 minimum to mobile top-up of 33.33', async () => {
    await expect(feeOf(ServiceType.MOBILE_TOPUP, '33.33')).resolves.toMatchObject({
      fee: '1.00',
      promotion: false,
    });
  });

  it('charges 1.5% with half-up rounding for mobile top-up of 100.00', async () => {
    await expect(feeOf(ServiceType.MOBILE_TOPUP, '100.00')).resolves.toMatchObject({
      fee: '1.50',
      promotion: false,
    });
  });

  it('rounds 1.5% of 66.67 half-up and still applies the minimum', async () => {
    await expect(feeOf(ServiceType.MOBILE_TOPUP, '66.67')).resolves.toMatchObject({
      fee: '1.00',
      promotion: false,
    });
  });

  it('charges the lower internet tier at 199.99', async () => {
    await expect(feeOf(ServiceType.INTERNET, '199.99')).resolves.toMatchObject({
      fee: '2.00',
      promotion: false,
    });
  });

  it('charges the lower internet tier at 200.00 (inclusive)', async () => {
    await expect(feeOf(ServiceType.INTERNET, '200.00')).resolves.toMatchObject({
      fee: '2.00',
      promotion: false,
    });
  });

  it('charges the upper internet tier at 200.01', async () => {
    await expect(feeOf(ServiceType.INTERNET, '200.01')).resolves.toMatchObject({
      fee: '4.00',
      promotion: false,
    });
  });

  it('charges the upper internet tier at 1000.00', async () => {
    await expect(feeOf(ServiceType.INTERNET, '1000.00')).resolves.toMatchObject({
      fee: '4.00',
      promotion: false,
    });
  });

  it('makes the fee zero inside an active promotion window', async () => {
    promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-01T00:00:00Z'),
      endDate: new Date('2026-06-30T23:59:59Z'),
      active: true,
    };
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '0.00',
      promotion: true,
    });
  });

  it('includes the promotion start date in the window', async () => {
    promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-15T12:00:00Z'),
      endDate: new Date('2026-06-20T12:00:00Z'),
      active: true,
    };
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '0.00',
      promotion: true,
    });
  });

  it('includes the promotion end date in the window', async () => {
    promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-01T12:00:00Z'),
      endDate: new Date('2026-06-15T12:00:00Z'),
      active: true,
    };
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '0.00',
      promotion: true,
    });
  });

  it('ignores a promotion after its end date', async () => {
    promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-01T00:00:00Z'),
      endDate: new Date('2026-06-14T23:59:59Z'),
      active: true,
    };
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('ignores an inactive promotion', async () => {
    promotion = {
      serviceType: ServiceType.ELECTRICITY,
      feeAmount: '0.00',
      startDate: new Date('2026-06-01T00:00:00Z'),
      endDate: new Date('2026-06-30T23:59:59Z'),
      active: false,
    };
    await expect(feeOf(ServiceType.ELECTRICITY, '199.99')).resolves.toMatchObject({
      fee: '2.50',
      promotion: false,
    });
  });

  it('rejects an unknown service type', async () => {
    await expect(
      feeOf('GAS' as ServiceType, '100.00'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects a service whose rule is inactive', async () => {
    disabledRule = ServiceType.WATER;
    await expect(feeOf(ServiceType.WATER, '100.00')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('rejects a JavaScript number amount', async () => {
    await expect(
      service.calculate(ServiceType.ELECTRICITY, 10 as never, RULE_DATE),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a zero amount', async () => {
    await expect(feeOf(ServiceType.ELECTRICITY, '0.00')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
