import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletModule } from '../wallet/wallet.module';
import { CommissionService } from './commission.service';
import { COMMISSION_REPOSITORY } from './commission.tokens';
import { Commission } from './entities/commission.entity';
import { TypeOrmCommissionRepository } from './repositories/typeorm-commission.repository';

@Module({
  imports: [TypeOrmModule.forFeature([Commission]), WalletModule],
  providers: [
    CommissionService,
    {
      provide: COMMISSION_REPOSITORY,
      useClass: TypeOrmCommissionRepository,
    },
  ],
  exports: [CommissionService],
})
export class CommissionModule {}
