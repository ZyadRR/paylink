import { Inject, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EVENT_BUS, type EventBus } from '../events/event-bus';

export interface HealthReport {
  status: 'ok' | 'degraded' | 'down';
  database: 'up' | 'down';
  broker: 'up' | 'down';
  uptimeSeconds: number;
  checkedAt: string;
}

@Injectable()
export class HealthService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(EVENT_BUS) private readonly bus: EventBus,
  ) {}

  /**
   * The database is required (down => 503, so deploys roll back). The broker is
   * not: payments still complete without it, so a broker outage is `degraded`.
   */
  async check(): Promise<HealthReport> {
    let database: HealthReport['database'] = 'up';
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      database = 'down';
    }
    const broker = this.bus.isConnected() ? 'up' : 'down';
    return {
      status:
        database === 'down' ? 'down' : broker === 'down' ? 'degraded' : 'ok',
      database,
      broker,
      uptimeSeconds: Math.round(process.uptime()),
      checkedAt: new Date().toISOString(),
    };
  }
}
