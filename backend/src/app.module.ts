import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { ApiModule } from './api.module';
import { WalletModule } from './wallet/wallet.module';

@Module({
  imports: [DatabaseModule, WalletModule, ApiModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
