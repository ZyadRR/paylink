import type {
  DataSource,
  EntityManager,
  Repository,
  SelectQueryBuilder,
} from 'typeorm';
import { BalanceBucket } from '../domain/balance-bucket.enum';
import { LedgerEntryType } from '../domain/ledger-entry-type.enum';
import { LedgerEntry } from '../entities/ledger-entry.entity';
import { TypeOrmLedgerRepository } from './typeorm-ledger.repository';

type LedgerRepositoryMock = Pick<
  Repository<LedgerEntry>,
  'create' | 'find' | 'createQueryBuilder'
>;

describe('TypeOrmLedgerRepository', () => {
  let repository: LedgerRepositoryMock;
  let dataSource: Pick<DataSource, 'transaction'>;
  let manager: Pick<EntityManager, 'save'>;
  let ledgerRepository: TypeOrmLedgerRepository;

  beforeEach(() => {
    repository = {
      create: jest.fn((value) => value as LedgerEntry),
      find: jest.fn(),
      createQueryBuilder: jest.fn(),
    };

    manager = {
      save: jest.fn(async (_entity, rows) =>
        (rows as LedgerEntry[]).map((row, index) =>
          Object.assign({}, row, { entryId: String(index + 1) }),
        ),
      ),
    };

    dataSource = {
      transaction: jest.fn(async (callback) =>
        callback(manager as unknown as EntityManager),
      ),
    };

    ledgerRepository = new TypeOrmLedgerRepository(
      repository as unknown as Repository<LedgerEntry>,
      dataSource as unknown as DataSource,
    );
  });

  describe('append', () => {
    it('inserts all entries in one transaction', async () => {
      const saved = await ledgerRepository.append([
        {
          walletId: '1',
          entryType: LedgerEntryType.TOPUP,
          balanceBucket: BalanceBucket.AVAILABLE,
          amount: '10.00',
          topupId: '5',
        },
      ]);

      expect(repository.create).toHaveBeenCalledWith({
        walletId: '1',
        entryType: LedgerEntryType.TOPUP,
        balanceBucket: BalanceBucket.AVAILABLE,
        amount: '10.00',
        paymentId: null,
        topupId: '5',
        refundRequestId: null,
        commissionId: null,
        holdId: null,
      });
      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(manager.save).toHaveBeenCalledWith(LedgerEntry, [
        expect.objectContaining({ walletId: '1', amount: '10.00' }),
      ]);
      expect(saved).toHaveLength(1);
      expect(saved[0]?.entryId).toBe('1');
    });

    it('does not start a transaction for an empty batch', async () => {
      await expect(ledgerRepository.append([])).resolves.toEqual([]);
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('balances', () => {
    it('returns both buckets from one grouped query', async () => {
      const select = jest.fn().mockReturnThis();
      const addSelect = jest.fn().mockReturnThis();
      const where = jest.fn().mockReturnThis();
      const groupBy = jest.fn().mockReturnThis();
      const getRawMany = jest.fn().mockResolvedValue([
        { bucket: BalanceBucket.AVAILABLE, total: '79.50' },
        { bucket: BalanceBucket.HELD, total: '30.00' },
      ]);
      const queryBuilder = {
        select,
        addSelect,
        where,
        groupBy,
        getRawMany,
      } as unknown as SelectQueryBuilder<LedgerEntry>;

      jest
        .mocked(repository.createQueryBuilder)
        .mockReturnValue(queryBuilder);

      await expect(ledgerRepository.balances('1')).resolves.toEqual({
        available: '79.50',
        held: '30.00',
      });

      expect(select).toHaveBeenCalledWith('entry.balanceBucket', 'bucket');
      expect(addSelect).toHaveBeenCalledWith(
        'COALESCE(SUM(entry.amount), 0)',
        'total',
      );
      expect(where).toHaveBeenCalledWith('entry.walletId = :walletId', {
        walletId: '1',
      });
      expect(groupBy).toHaveBeenCalledWith('entry.balanceBucket');
      expect(getRawMany).toHaveBeenCalled();
    });

    it('returns zeros for buckets with no entries', async () => {
      const queryBuilder = {
        select: jest.fn().mockReturnThis(),
        addSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        groupBy: jest.fn().mockReturnThis(),
        getRawMany: jest.fn().mockResolvedValue([]),
      } as unknown as SelectQueryBuilder<LedgerEntry>;

      jest
        .mocked(repository.createQueryBuilder)
        .mockReturnValue(queryBuilder);

      await expect(ledgerRepository.balances('1')).resolves.toEqual({
        available: '0',
        held: '0',
      });
    });
  });

  describe('sum', () => {
    it('returns the database total for one bucket', async () => {
      const select = jest.fn().mockReturnThis();
      const where = jest.fn().mockReturnThis();
      const andWhere = jest.fn().mockReturnThis();
      const getRawOne = jest.fn().mockResolvedValue({ total: '12.34' });
      const queryBuilder = {
        select,
        where,
        andWhere,
        getRawOne,
      } as unknown as SelectQueryBuilder<LedgerEntry>;

      jest
        .mocked(repository.createQueryBuilder)
        .mockReturnValue(queryBuilder);

      await expect(
        ledgerRepository.sum('1', BalanceBucket.AVAILABLE),
      ).resolves.toBe('12.34');

      expect(select).toHaveBeenCalledWith(
        'COALESCE(SUM(entry.amount), 0)',
        'total',
      );
      expect(where).toHaveBeenCalledWith('entry.walletId = :walletId', {
        walletId: '1',
      });
      expect(andWhere).toHaveBeenCalledWith(
        'entry.balanceBucket = :bucket',
        { bucket: BalanceBucket.AVAILABLE },
      );
    });

    it('returns zero when the database returns no row', async () => {
      const queryBuilder = {
        select: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getRawOne: jest.fn().mockResolvedValue(null),
      } as unknown as SelectQueryBuilder<LedgerEntry>;

      jest
        .mocked(repository.createQueryBuilder)
        .mockReturnValue(queryBuilder);

      await expect(
        ledgerRepository.sum('1', BalanceBucket.HELD),
      ).resolves.toBe('0');
    });
  });

  it('lists the wallet entries in creation order', async () => {
    const entries = [{ entryId: '1' }] as LedgerEntry[];
    jest.mocked(repository.find).mockResolvedValue(entries);

    await expect(ledgerRepository.list('1')).resolves.toBe(entries);
    expect(repository.find).toHaveBeenCalledWith({
      where: { walletId: '1' },
      order: { createdAt: 'ASC', entryId: 'ASC' },
    });
  });
});
