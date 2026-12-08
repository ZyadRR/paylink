import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletModule } from '../wallet/wallet.module';
import { User } from './entities/user.entity';
import { AccountsService } from './accounts.service';

@Module({
  imports: [TypeOrmModule.forFeature([User]), WalletModule],
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}
