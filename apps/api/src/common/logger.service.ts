import { Injectable, LoggerService, LogLevel } from '@nestjs/common';

export interface LogContext {
  runId?: string;
  jobId?: string;
  stage?: string;
  attempt?: number;
  idempotencyKey?: string;
  model?: string;
  [key: string]: unknown;
}

@Injectable()
export class StructuredLogger implements LoggerService {
  private formatLog(level: LogLevel, message: unknown, context?: LogContext | string) {
    const timestamp = new Date().toISOString();
    const correlation = typeof context === 'object' && context !== null ? context : { context };
    return JSON.stringify({
      timestamp,
      level,
      message,
      ...correlation,
    });
  }

  log(message: unknown, context?: LogContext | string) {
    process.stdout.write(`${this.formatLog('log', message, context)}\n`);
  }

  error(message: unknown, trace?: string, context?: LogContext | string) {
    const ctx = typeof context === 'object' && context !== null ? { ...context, trace } : { context, trace };
    process.stderr.write(`${this.formatLog('error', message, ctx)}\n`);
  }

  warn(message: unknown, context?: LogContext | string) {
    process.stdout.write(`${this.formatLog('warn', message, context)}\n`);
  }

  debug(message: unknown, context?: LogContext | string) {
    process.stdout.write(`${this.formatLog('debug', message, context)}\n`);
  }

  verbose(message: unknown, context?: LogContext | string) {
    process.stdout.write(`${this.formatLog('verbose', message, context)}\n`);
  }
}
