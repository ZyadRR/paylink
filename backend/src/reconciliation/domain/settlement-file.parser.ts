import { BadRequestException } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { SettlementRow, SettlementStatus } from './reconciliation.types';

const REQUIRED = ['payment_reference', 'amount', 'status'];
const STATUS_ALIASES: Record<string, SettlementStatus> = {
  PAID: 'PAID',
  SETTLED: 'PAID',
  SUCCESS: 'PAID',
  FAILED: 'FAILED',
  REJECTED: 'FAILED',
  REVERSED: 'FAILED',
};

function splitLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Settlement CSV: header `payment_reference,biller_transaction_id,amount,status`
 * (biller_transaction_id is optional). Amounts are parsed as exact decimals.
 */
export function parseSettlementFile(csv: string): SettlementRow[] {
  const lines = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new BadRequestException(
      'Settlement file needs a header row and at least one data row',
    );
  }

  const header = splitLine(lines[0]).map((cell) => cell.toLowerCase());
  const missing = REQUIRED.filter((column) => !header.includes(column));
  if (missing.length > 0) {
    throw new BadRequestException(
      `Settlement file is missing column(s): ${missing.join(', ')}`,
    );
  }
  const index = (column: string) => header.indexOf(column);

  return lines.slice(1).map((line, i) => {
    const cells = splitLine(line);
    const lineNumber = i + 2;
    const paymentReference = cells[index('payment_reference')] ?? '';
    if (!paymentReference) {
      throw new BadRequestException(
        `Line ${lineNumber}: payment_reference is empty`,
      );
    }
    let amount: Decimal;
    try {
      amount = new Decimal(cells[index('amount')] ?? '');
    } catch {
      throw new BadRequestException(
        `Line ${lineNumber}: amount is not a number`,
      );
    }
    if (amount.isNegative()) {
      throw new BadRequestException(`Line ${lineNumber}: amount is negative`);
    }
    const status = STATUS_ALIASES[(cells[index('status')] ?? '').toUpperCase()];
    if (!status) {
      throw new BadRequestException(
        `Line ${lineNumber}: unknown status "${cells[index('status')] ?? ''}"`,
      );
    }
    const txIndex = index('biller_transaction_id');
    return {
      paymentReference,
      billerTransactionId: txIndex >= 0 ? cells[txIndex] || null : null,
      amount: amount.toFixed(2),
      status,
    };
  });
}
