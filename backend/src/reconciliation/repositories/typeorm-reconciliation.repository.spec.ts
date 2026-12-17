import type { Repository } from 'typeorm';
import type {
  ReconciliationDifference,
  ReconciliationPaymentSnapshot,
  ReconciliationRun,
} from '../entities/reconciliation.entity';
import { TypeOrmReconciliationRepository } from './typeorm-reconciliation.repository';

describe('TypeOrmReconciliationRepository', () => {
  const manager = {
    create: jest.fn((_t: unknown, v: unknown) => v),
    save: jest.fn((v: unknown) =>
      Promise.resolve({
        id: '9',
        createdAt: new Date('2026-12-13'),
        ...(v as object),
      }),
    ),
    insert: jest.fn().mockResolvedValue(undefined),
  };
  const snapshots = { query: jest.fn(), find: jest.fn() };
  const runs = {
    find: jest.fn(),
    findOne: jest.fn(),
    manager: {
      transaction: jest.fn((fn: (m: typeof manager) => unknown) => fn(manager)),
    },
  };
  const differences = { find: jest.fn() };
  let repository: TypeOrmReconciliationRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    snapshots.query.mockResolvedValue(undefined);
    snapshots.find.mockResolvedValue([]);
    repository = new TypeOrmReconciliationRepository(
      snapshots as unknown as Repository<ReconciliationPaymentSnapshot>,
      runs as unknown as Repository<ReconciliationRun>,
      differences as unknown as Repository<ReconciliationDifference>,
    );
  });

  it('upserts a snapshot but never lets an older event overwrite a newer one', async () => {
    const at = new Date('2026-12-12T10:00:00Z');
    await repository.upsertSnapshot({
      paymentReference: 'PAY-1',
      billerCode: 'ELECTROCO',
      amount: '10.00',
      status: 'FAILED',
      billerTransactionId: null,
      lastEventType: 'PaymentFailed',
      lastEventAt: at,
    });

    const [sql, params] = snapshots.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('ON CONFLICT (payment_reference) DO UPDATE');
    expect(sql).toContain('last_event_at <= EXCLUDED.last_event_at');
    expect(params).toEqual([
      'PAY-1',
      'ELECTROCO',
      '10.00',
      'FAILED',
      null,
      'PaymentFailed',
      at,
    ]);
  });

  it('does not query when there are no references', async () => {
    await expect(repository.findSnapshots([])).resolves.toEqual([]);
    expect(snapshots.find).not.toHaveBeenCalled();
    await repository.findSnapshots(['A']);
    expect(snapshots.find).toHaveBeenCalledTimes(1);
  });

  it('finds completed snapshots for a biller and period', async () => {
    await repository.findCompletedSnapshots(
      'ELECTROCO',
      new Date('2026-12-12'),
      new Date('2026-12-13'),
    );
    const arg = snapshots.find.mock.calls[0][0] as {
      where: { billerCode: string; status: string };
    };
    expect(arg.where).toMatchObject({
      billerCode: 'ELECTROCO',
      status: 'COMPLETED',
    });
  });

  const baseRun = {
    billerCode: 'ELECTROCO',
    fileName: null,
    uploadedBy: '1',
    totalRows: 2,
    matchedRows: 1,
    differenceCount: 1,
  };

  it('saves the run and its differences in one transaction', async () => {
    const difference = {
      type: 'AMOUNT_MISMATCH' as const,
      paymentReference: 'P1',
      ourStatus: 'COMPLETED',
      billerStatus: 'PAID',
      ourAmount: '1.00',
      billerAmount: '2.00',
      flaggedForSupport: true,
    };

    const saved = await repository.saveRun({
      ...baseRun,
      differences: [difference],
    });

    expect(runs.manager.transaction).toHaveBeenCalledTimes(1);
    expect(saved.id).toBe('9');
    expect(manager.insert).toHaveBeenCalledWith(expect.anything(), [
      { ...difference, runId: '9' },
    ]);
  });

  it('skips the difference insert for a clean run', async () => {
    await repository.saveRun({
      ...baseRun,
      differenceCount: 0,
      differences: [],
    });
    expect(manager.insert).not.toHaveBeenCalled();
  });

  it('returns null for a missing run and the full report for an existing one', async () => {
    runs.findOne.mockResolvedValueOnce(null);
    await expect(repository.findRun('1')).resolves.toBeNull();

    runs.findOne.mockResolvedValueOnce({
      id: '1',
      ...baseRun,
      createdAt: new Date(),
    });
    differences.find.mockResolvedValueOnce([
      {
        type: 'MISSING_IN_OUR_SYSTEM',
        paymentReference: 'X',
        ourStatus: null,
        billerStatus: 'PAID',
        ourAmount: null,
        billerAmount: '5.00',
        flaggedForSupport: true,
      },
    ]);
    const run = await repository.findRun('1');
    expect(run?.differences).toEqual([
      expect.objectContaining({
        type: 'MISSING_IN_OUR_SYSTEM',
        paymentReference: 'X',
      }),
    ]);
  });

  it('lists the newest runs first', async () => {
    runs.find.mockResolvedValue([]);
    await repository.listRuns(5);
    expect(runs.find).toHaveBeenCalledWith({
      order: { createdAt: 'DESC' },
      take: 5,
    });
  });
});
