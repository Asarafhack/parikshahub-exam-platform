import crypto from 'node:crypto';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  service: string;
  correlationId?: string;
  message: string;
  meta?: Record<string, unknown>;
}

export class Logger {
  constructor(private readonly service: string) {}

  private emit(level: LogLevel, message: string, correlationId?: string, meta?: Record<string, unknown>): void {
    if (process.env.LOG_SILENT === 'true') return;
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      ...(correlationId ? { correlationId } : {}),
      message,
      ...(meta ? { meta } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') {
      console.error(line);
    } else if (level === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  }

  info(message: string, correlationId?: string, meta?: Record<string, unknown>): void {
    this.emit('info', message, correlationId, meta);
  }

  warn(message: string, correlationId?: string, meta?: Record<string, unknown>): void {
    this.emit('warn', message, correlationId, meta);
  }

  error(message: string, correlationId?: string, meta?: Record<string, unknown>): void {
    this.emit('error', message, correlationId, meta);
  }
}

export function newCorrelationId(): string {
  return crypto.randomUUID();
}
