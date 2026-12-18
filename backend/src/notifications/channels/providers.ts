import { Injectable, Logger } from '@nestjs/common';

export interface NotificationProvider {
  send(to: string, subject: string, body: string): Promise<void>;
}

/**
 * Simulated provider. MODE can be `ok` or `down`; `down` makes every call fail,
 * which is how the demo and hard case #5 show a dead SMS provider.
 */
abstract class SimulatedProvider implements NotificationProvider {
  protected abstract readonly name: string;
  protected abstract readonly modeEnv: string;
  private readonly logger = new Logger('Provider');

  async send(to: string, subject: string, body: string): Promise<void> {
    if ((process.env[this.modeEnv] ?? 'ok').toLowerCase() === 'down') {
      throw new Error(`${this.name} provider unavailable`);
    }
    this.logger.log(
      `[${this.name}] to=${to} subject="${subject}" body="${body}"`,
    );
    return Promise.resolve();
  }
}

@Injectable()
export class SimulatedSmsProvider extends SimulatedProvider {
  protected readonly name = 'SMS';
  protected readonly modeEnv = 'SMS_PROVIDER_MODE';
}

@Injectable()
export class SimulatedEmailProvider extends SimulatedProvider {
  protected readonly name = 'EMAIL';
  protected readonly modeEnv = 'EMAIL_PROVIDER_MODE';
}

@Injectable()
export class SimulatedPushProvider extends SimulatedProvider {
  protected readonly name = 'PUSH';
  protected readonly modeEnv = 'PUSH_PROVIDER_MODE';
}
