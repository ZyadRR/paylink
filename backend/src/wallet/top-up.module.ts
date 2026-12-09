import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TopUp } from './entities/top-up.entity';
import { WalletModule } from './wallet.module';
import { TopUpService } from './top-up.service';

@Module({
  imports: [TypeOrmModule.forFeature([TopUp]), WalletModule],
  providers: [TopUpService],
  exports: [TopUpService],
})
export class TopUpModule {}
