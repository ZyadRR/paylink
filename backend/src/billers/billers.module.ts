
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { Payment } from '../payments/entities/payment.entity';
import { WalletModule } from '../wallet/wallet.module';

import { Biller } from './entities/biller.entity';
import { BillerServiceEntity } from './entities/biller-service.entity';
import { RequiredField } from './entities/required-field.entity';
import { TopUpNetCallbackEvent } from './entities/topupnet-callback.entity';

import { BillersController } from './billers.controller';
import { BillersService } from './billers.service';
import { TopUpNetCallbackController } from './topupnet-callback.controller';
import { TopUpNetCallbackService } from './topupnet-callback.service';

import { AquaCoAdapter } from './adapters/aquaco.adapter';
import { ElectroCoAdapter } from './adapters/electroco.adapter';
import { TopUpNetAdapter } from './adapters/topupnet.adapter';
import { BillerAdapterRegistry } from './adapters/biller-adapter.registry';

import { BILLER_ADAPTER_REGISTRY } from '../payments/ports/biller-registry.port';

@Module({
  imports: [
    AuthModule,
    WalletModule,
    TypeOrmModule.forFeature([
      Biller,
      BillerServiceEntity,
      RequiredField,
      TopUpNetCallbackEvent,
      Payment,
    ]),
  ],
  controllers: [BillersController, TopUpNetCallbackController],
  providers: [
    BillersService,
    TopUpNetCallbackService,
    ElectroCoAdapter,
    AquaCoAdapter,
    TopUpNetAdapter,
    BillerAdapterRegistry,
    {
      provide: BILLER_ADAPTER_REGISTRY,
      useExisting: BillerAdapterRegistry,
    },
  ],
  exports: [BillersService, BILLER_ADAPTER_REGISTRY],
})
export class BillersModule {}
