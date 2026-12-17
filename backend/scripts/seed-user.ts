import 'reflect-metadata';
import argon2 from 'argon2';
import { DataSource } from 'typeorm';
import { User } from '../src/accounts/entities/user.entity';
import { UserRole } from '../src/auth/user-role.enum';
import { Wallet } from '../src/wallet/entities/wallet.entity';

const staffRoles = new Set<string>([
  UserRole.SUPPORT,
  UserRole.AGENT,
  UserRole.ADMIN,
]);

export interface SeedUserInput {
  name: string;
  email: string;
  phone: string;
  password: string;
  role: string;
}

export function readSeedUserInput(
  env: NodeJS.ProcessEnv = process.env,
): SeedUserInput {
  const name = env.SEED_USER_NAME?.trim();
  const email = env.SEED_USER_EMAIL?.trim().toLowerCase();
  const phone = env.SEED_USER_PHONE?.trim();
  const password = env.SEED_USER_PASSWORD;
  const role = env.SEED_USER_ROLE?.trim().toUpperCase();

  if (!name || !email || !phone || !password || !role) {
    throw new Error(
      'SEED_USER_NAME, SEED_USER_EMAIL, SEED_USER_PHONE, SEED_USER_PASSWORD and SEED_USER_ROLE are required',
    );
  }

  if (!staffRoles.has(role)) {
    throw new Error('SEED_USER_ROLE must be SUPPORT, AGENT or ADMIN');
  }

  return { name, email, phone, password, role };
}

export async function seedUser(
  dataSource: DataSource,
  input: SeedUserInput,
): Promise<{ userId: string; role: string; walletCreated: boolean }> {
  const existing = await dataSource.getRepository(User).findOneBy({
    email: input.email,
  });

  if (existing) {
    throw new Error('A user with this email already exists');
  }

  const passwordHash = await argon2.hash(input.password, {
    type: argon2.argon2id,
  });
  const savedUser = await dataSource.getRepository(User).save({
    fullName: input.name,
    email: input.email,
    phone: input.phone,
    passwordHash,
    role: input.role,
    verificationLevel: 'BASIC',
  });

  let walletCreated = false;
  if (input.role === UserRole.AGENT) {
    await dataSource.getRepository(Wallet).save({
      userId: savedUser.userId,
      currency: 'EGP',
    });
    walletCreated = true;
  }

  return { userId: savedUser.userId, role: savedUser.role, walletCreated };
}

export async function runSeedUser(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const input = readSeedUserInput();
  const dataSource = new DataSource({
    type: 'postgres',
    url: databaseUrl,
    entities: [User, Wallet],
    synchronize: false,
  });

  await dataSource.initialize();
  try {
    const result = await seedUser(dataSource, input);
    process.stdout.write(
      `Created ${result.role} user ${result.userId}; wallet created: ${result.walletCreated}\n`,
    );
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  runSeedUser().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Seed failed: ${message}\n`);
    process.exitCode = 1;
  });
}
