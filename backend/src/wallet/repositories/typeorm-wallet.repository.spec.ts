import type { Repository } from 'typeorm';
import type { Wallet } from '../entities/wallet.entity';
import { TypeOrmWalletRepository } from './typeorm-wallet.repository';

type WalletRepositoryMock = Pick<
  Repository<Wallet>,
  'create' | 'save' | 'findOneBy'
>;

describe('TypeOrmWalletRepository', () => {
  let repository: WalletRepositoryMock;
  let walletRepository: TypeOrmWalletRepository;

  beforeEach(() => {
    repository = {
      create: jest.fn((value) => value as Wallet),
      save: jest.fn(
        async () =>
          ({
            walletId: '1',
            userId: '7',
            currency: 'EGP',
            createdAt: new Date(),
          }) as Wallet,
      ),
      findOneBy: jest.fn(),
    };

    walletRepository = new TypeOrmWalletRepository(
      repository as unknown as Repository<Wallet>,
    );
  });

  it('creates and saves a wallet', async () => {
    const wallet = await walletRepository.create({
      userId: '7',
      currency: 'EGP',
    });

    expect(repository.create).toHaveBeenCalledWith({
      userId: '7',
      currency: 'EGP',
    });
    expect(repository.save).toHaveBeenCalled();
    expect(wallet.walletId).toBe('1');
  });

  it('finds a wallet by id', async () => {
    const expected = { walletId: '1' } as Wallet;
    jest.mocked(repository.findOneBy).mockResolvedValue(expected);

    await expect(walletRepository.findById('1')).resolves.toBe(expected);
    expect(repository.findOneBy).toHaveBeenCalledWith({ walletId: '1' });
  });

  it('finds a wallet by user id', async () => {
    const expected = { walletId: '1', userId: '7' } as Wallet;
    jest.mocked(repository.findOneBy).mockResolvedValue(expected);

    await expect(walletRepository.findByUserId('7')).resolves.toBe(expected);
    expect(repository.findOneBy).toHaveBeenCalledWith({ userId: '7' });
  });
});
