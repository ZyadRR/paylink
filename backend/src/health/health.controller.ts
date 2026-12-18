import { Controller, Get, Res } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Liveness and dependency check (used by deploy and rollback)',
  })
  @ApiOkResponse({ description: 'Database is up. Status is ok or degraded.' })
  @ApiServiceUnavailableResponse({ description: 'Database is down.' })
  async check(@Res({ passthrough: true }) res: Response) {
    const report = await this.health.check();
    if (report.status === 'down') res.status(503);
    return report;
  }
}
