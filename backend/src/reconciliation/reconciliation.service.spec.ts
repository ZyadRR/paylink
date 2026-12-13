import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuditService } from '../audit/audit.service';
import type { PaymentEventMessage } from '../events/payment-event.message';
import type {
  PaymentSnapshot,
  ReconciliationRepository,
  ReconciliationRunRecord,
} from './domain/reconciliation.types';
import { ReconciliationService } from './reconciliation.service';

function fakeRepository() {
  const snapshots = new Map<string, PaymentSnapshot>();
  const saveRun = jest.fn(
    (run: Parameters<ReconciliationRepository['saveRun']>[0]) =>
      Promise.resolve({
        ...run,
        id: '1',
        createdAt: new Date(),
      } as ReconciliationRunRecord),
  );
  const findCompletedSnapshots = jest.fn<
    Promise<PaymentSnapshot[]>,
    [string, Date, Date]
  >(() => Promise.resolve([]));
  const findRun = jest.fn<Promise<ReconciliationRunRecord | null>, [string]>(
    () => Promise.resolve(null),
  );
  const listRuns = jest.fn<
    Promise<Omit<ReconciliationRunRecord, 'differences'>[]>,
    [number]
  >(() => Promise.resolve([]));
  const repo: ReconciliationRepository = {
    upsertSnapshot: jest.fn((s) => {
      snapshots.set(s.paymentReference, s);
      return Promise.resolve();
    }),
    findSnapshots: jest.fn((refs: string[]) =>
      Promise.resolve(
        refs.flatMap((r) => (snapshots.has(r) ? [snapshots.get(r)!] : [])),
      ),
    ),
    findCompletedSnapshots,
    saveRun,
    findRun,
    listRuns,
  };
  return {
    repo,
    snapshots,
    saveRun,
    findCompletedSnapshots,
    findRun,
    listRuns,
  };
}

const event = (
  type: PaymentEventMessage['type'],
  reference = 'PAY-1',
  amount = '100.00',
): PaymentEventMessage => ({
  eventId: 'e',
  type,
  occurredAt: '2026-12-12T10:00:00.000Z',
  payment: {
    paymentReference: reference,
    customerId: '1',
    agentId: null,
    billerCode: 'ELECTROCO',
    serviceCode: 'ELECTRICITY',
    accountReference: 'a',
    billerTransactionId: null,
    amount,
    feeAmount: '2.50',
    totalAmount: '102.50',
    status: 'X',
    failureCode: null,
    failureMessage: null,
  },
});

describe('ReconciliationService', () => {
  let audit: jest.Mocked<Pick<AuditService, 'record'>>;
  let setup: ReturnType<typeof fakeRepository>;
  let service: ReconciliationService;

  beforeEach(() => {
    audit = { record: jest.fn().mockResolvedValue({}) };
    setup = fakeRepository();
    service = new ReconciliationService(
      setup.repo,
      audit as unknown as AuditService,
    );
  });

  it('keeps a snapshot of the latest payment state from events', async () => {
    await service.recordPaymentEvent(event('PaymentFailed'));

    expect(setup.snapshots.get('PAY-1')).toMatchObject({
      status: 'FAILED',
      billerCode: 'ELECTROCO',
      amount: '100.00',
      lastEventType: 'PaymentFailed',
    });
  });

  // Hard case #7, end to end through the service: the event says Failed,
  // the biller's file says Paid, and the report flags it for support.
  it('reports a payment we marked Failed that the biller settled as Paid', async () => {
    await service.recordPaymentEvent(event('PaymentFailed', 'PAY-7', '80.00'));

    const run = await service.reconcile(
      {
        billerCode: 'electroco',
        csv: 'payment_reference,biller_transaction_id,amount,status\nPAY-7,TX-7,80.00,PAID',
        fileName: 'settlement.csv',
      },
      '99',
    );

    expect(run.differenceCount).toBe(1);
    expect(run.differences[0]).toMatchObject({
      type: 'FAILED_HERE_PAID_AT_BILLER',
      paymentReference: 'PAY-7',
      flaggedForSupport: true,
    });
    expect(setup.saveRun).toHaveBeenCalledWith(
      expect.objectContaining({ billerCode: 'ELECTROCO', uploadedBy: '99' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: '99',
        action: 'RECONCILIATION_RUN',
        entityId: '1',
      }),
    );
  });

  it('also checks completed payments missing from the file when a period is given', async () => {
    setup.findCompletedSnapshots.mockResolvedValue([
      {
        paymentReference: 'LOST',
        billerCode: 'ELECTROCO',
        amount: '10.00',
        status: 'COMPLETED',
        billerTransactionId: null,
        lastEventType: 'PaymentCompleted',
        lastEventAt: new Date('2026-12-12T09:00:00Z'),
      },
    ]);
    await service.recordPaymentEvent(event('PaymentCompleted', 'PAY-1'));

    const run = await service.reconcile(
      {
        billerCode: 'ELECTROCO',
        csv: 'payment_reference,amount,status\nPAY-1,100.00,PAID',
        from: '2026-12-12T00:00:00Z',
        to: '2026-12-12T23:59:59Z',
      },
      '99',
    );

    expect(run.differences.map((d) => d.type)).toEqual([
      'MISSING_IN_SETTLEMENT',
    ]);
    expect(run.matchedRows).toBe(1);
  });

  it.each([
    ['a missing billerCode', { billerCode: ' ', csv: 'x' }],
    [
      'only one of from/to',
      { billerCode: 'A', csv: 'x', from: '2026-12-12T00:00:00Z' },
    ],
    [
      'an invalid period',
      {
        billerCode: 'A',
        csv: 'payment_reference,amount,status\nP,1,PAID',
        from: 'nope',
        to: '2026-12-12T00:00:00Z',
      },
    ],
    [
      'a reversed period',
      {
        billerCode: 'A',
        csv: 'payment_reference,amount,status\nP,1,PAID',
        from: '2026-12-13T00:00:00Z',
        to: '2026-12-12T00:00:00Z',
      },
    ],
  ])('rejects %s', async (_name, input) => {
    await expect(service.reconcile(input, '1')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(setup.saveRun).not.toHaveBeenCalled();
  });

  it('returns a stored run or 404', async () => {
    await expect(service.getRun('abc')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(service.getRun('5')).rejects.toBeInstanceOf(NotFoundException);

    const stored = { id: '5' } as ReconciliationRunRecord;
    setup.findRun.mockResolvedValue(stored);
    await expect(service.getRun('5')).resolves.toBe(stored);
  });

  it('lists recent runs', async () => {
    await service.listRuns();
    expect(setup.listRuns).toHaveBeenCalledWith(50);
  });
});
