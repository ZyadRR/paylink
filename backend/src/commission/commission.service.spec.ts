import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { LedgerEntryType } from '../wallet/domain/ledger-entry-type.enum';
import type { WalletService } from '../wallet/wallet.service';
import { CommissionService } from './commission.service';
import { CommissionStatus } from './domain/commission-status.enum';
import type {
  CommissionRecord,
  CommissionRepository,
  LedgerCreditRef,
  NewCommission,
} from './domain/commission.model';

class FakeCommissionRepository implements CommissionRepository {
  readonly records = new Map<string, CommissionRecord>();
  readonly credits = new Map<string, LedgerCreditRef>();
  duplicateOnCreate = false;
  private nextId = 1;
  private findCalls = 0;

  async findByPayment(paymentId: string): Promise<CommissionRecord | null> {
    this.findCalls += 1;
    if (this.duplicateOnCreate && this.findCalls === 1) {
      return null;
    }
    return this.records.get(paymentId) ?? null;
  }

  async createPending(input: NewCommission): Promise<CommissionRecord> {
    if (this.duplicateOnCreate) {
      throw Object.assign(new Error('duplicate key'), { code: '23505' });
    }
    const record: CommissionRecord = {
      commissionId: String(this.nextId++),
      ...input,
      status: CommissionStatus.PENDING,
    };
    this.records.set(input.paymentId, record);
    return record;
  }

  async save(record: CommissionRecord): Promise<CommissionRecord> {
    this.records.set(record.paymentId, record);
    return record;
  }

  async findLedgerCredit(commissionId: string): Promise<LedgerCreditRef | null> {
    return this.credits.get(commissionId) ?? null;
  }
}

describe('CommissionService', () => {
  let repository: FakeCommissionRepository;
  let walletService: Pick<WalletService, 'credit'>;
  let config: Pick<ConfigService, 'get'>;
  let service: CommissionService;
  let entryCounter: number;

  function createService(rate?: string): CommissionService {
    config = {
      get: jest.fn(() => rate),
    };
    return new CommissionService(
      repository as CommissionRepository,
      walletService as WalletService,
      config as ConfigService,
    );
  }

  beforeEach(() => {
    repository = new FakeCommissionRepository();
    entryCounter = 0;
    walletService = {
      credit: jest.fn(async () => ({
        entryId: `entry-${++entryCounter}`,
      })),
    };
    service = createService();
  });

  it('credits 40% of a 2.50 service fee to the agent wallet', async () => {
    const result = await service.creditForPayment('pay-1', 'agent-1', '2.50');

    expect(result).toMatchObject({
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    });
    expect(walletService.credit).toHaveBeenCalledWith(
      'agent-1',
      expect.anything(),
      {
        entryType: LedgerEntryType.COMMISSION,
        commissionId: result?.commissionId,
        paymentId: 'pay-1',
      },
      expect.objectContaining({
        actorUserId: null,
        reason: 'agent commission',
      }),
    );
  });

  it('uses 0.40 by default when COMMISSION_RATE is unset', async () => {
    service = createService();
    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toMatchObject({
      amount: '1.00',
    });
  });

  it('uses a configured decimal rate and rounds half-up', async () => {
    service = createService('0.25');
    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toMatchObject({
      amount: '0.63',
    });
  });

  it('writes nothing for a zero service fee', async () => {
    await expect(service.creditForPayment('pay-1', 'agent-1', '0.00')).resolves.toBeNull();
    expect(walletService.credit).not.toHaveBeenCalled();
    expect(repository.records.size).toBe(0);
  });

  it('returns the stored record for a completed payment without crediting again', async () => {
    const existing: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    };
    repository.records.set('pay-1', existing);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toEqual(
      existing,
    );
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('recovers a completed credit when the status update was lost', async () => {
    const pending: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.PENDING,
    };
    repository.records.set('pay-1', pending);
    repository.credits.set('7', { entryId: 'entry-99' });

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toMatchObject({
      status: CommissionStatus.COMPLETED,
    });
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('continues a pending commission that has no ledger credit yet', async () => {
    const pending: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.PENDING,
    };
    repository.records.set('pay-1', pending);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toMatchObject({
      status: CommissionStatus.COMPLETED,
    });
    expect(walletService.credit).toHaveBeenCalledTimes(1);
  });

  it('marks the commission FAILED and rethrows when the credit fails', async () => {
    const failure = new Error('credit failed');
    jest.mocked(walletService.credit).mockRejectedValueOnce(failure);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).rejects.toBe(
      failure,
    );
    expect(repository.records.get('pay-1')?.status).toBe(CommissionStatus.FAILED);
  });

  it('converges on the existing row when a concurrent insert hits the unique constraint', async () => {
    const winner: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    };
    repository.records.set('pay-1', winner);
    repository.duplicateOnCreate = true;

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).resolves.toEqual(
      winner,
    );
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('rejects a JavaScript number fee', async () => {
    await expect(
      service.creditForPayment('pay-1', 'agent-1', 2.5 as never),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a negative fee', async () => {
    await expect(
      service.creditForPayment('pay-1', 'agent-1', '-1.00'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a different agent wallet for the same payment', async () => {
    const existing: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    };
    repository.records.set('pay-1', existing);

    await expect(
      service.creditForPayment('pay-1', 'agent-2', '2.50'),
    ).rejects.toMatchObject({
      constructor: ConflictException,
      message: 'Commission already exists for this payment with different details',
    });
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('rejects a different fee for the same payment', async () => {
    const existing: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    };
    repository.records.set('pay-1', existing);

    await expect(
      service.creditForPayment('pay-1', 'agent-1', '1.00'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('treats 2.5 and 2.50 as the same fee for the same payment', async () => {
    const existing: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    };
    repository.records.set('pay-1', existing);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.5')).resolves.toEqual(
      existing,
    );
    expect(walletService.credit).not.toHaveBeenCalled();
  });

  it('retries a FAILED commission using stored inputs and pays exactly once', async () => {
    const failed: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.FAILED,
    };
    repository.records.set('pay-1', failed);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.5')).resolves.toMatchObject({
      commissionId: '7',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.COMPLETED,
    });
    expect(walletService.credit).toHaveBeenCalledTimes(1);
    expect(walletService.credit).toHaveBeenCalledWith(
      'agent-1',
      expect.anything(),
      {
        entryType: LedgerEntryType.COMMISSION,
        commissionId: '7',
        paymentId: 'pay-1',
      },
      expect.objectContaining({
        actorUserId: null,
        reason: 'agent commission',
      }),
    );
  });

  it('leaves the commission FAILED when a retry credit fails again', async () => {
    const failed: CommissionRecord = {
      commissionId: '7',
      paymentId: 'pay-1',
      agentWalletId: 'agent-1',
      feeAmount: '2.50',
      amount: '1.00',
      status: CommissionStatus.FAILED,
    };
    repository.records.set('pay-1', failed);
    const failure = new Error('credit failed again');
    jest.mocked(walletService.credit).mockRejectedValueOnce(failure);

    await expect(service.creditForPayment('pay-1', 'agent-1', '2.50')).rejects.toBe(
      failure,
    );
    expect(repository.records.get('pay-1')?.status).toBe(CommissionStatus.FAILED);
    expect(walletService.credit).toHaveBeenCalledTimes(1);
  });
});
