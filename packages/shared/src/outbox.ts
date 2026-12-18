import crypto from 'node:crypto';
import type { DurableBroker } from './broker.js';

export interface OutboxRecord {
  id: string;
  aggregateType: string;
  aggregateId: string;
  queue: string;
  eventType: string;
  eventVersion: number;
  correlationId: string;
  payload: unknown;
  priority: number;
  publishedAt: string | null;
  createdAt: string;
}

export class OutboxStore {
  private records: OutboxRecord[] = [];

  record(
    aggregateType: string,
    aggregateId: string,
    queue: string,
    eventType: string,
    payload: unknown,
    options?: { eventVersion?: number; correlationId?: string; priority?: number }
  ): OutboxRecord {
    const rec: OutboxRecord = {
      id: crypto.randomUUID(),
      aggregateType,
      aggregateId,
      queue,
      eventType,
      eventVersion: options?.eventVersion ?? 1,
      correlationId: options?.correlationId ?? crypto.randomUUID(),
      payload,
      priority: options?.priority ?? 1,
      publishedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.records.push(rec);
    return rec;
  }

  async flush(broker: DurableBroker): Promise<number> {
    let flushed = 0;
    for (const rec of this.records) {
      if (rec.publishedAt === null) {
        await broker.publish(rec.queue, rec.eventType, rec.payload, {
          id: rec.id,
          eventVersion: rec.eventVersion,
          correlationId: rec.correlationId,
          priority: rec.priority,
        });
        rec.publishedAt = new Date().toISOString();
        flushed += 1;
      }
    }
    return flushed;
  }

  getAll(): OutboxRecord[] {
    return [...this.records];
  }

  getPendingCount(): number {
    return this.records.filter((r) => r.publishedAt === null).length;
  }

  reset(): void {
    this.records = [];
  }
}

export class InboxStore {
  private processed = new Set<string>();

  hasProcessed(consumer: string, eventId: string): boolean {
    return this.processed.has(`${consumer}:${eventId}`);
  }

  markProcessed(consumer: string, eventId: string): void {
    this.processed.add(`${consumer}:${eventId}`);
  }

  reset(): void {
    this.processed.clear();
  }
}

export const globalOutbox = new OutboxStore();
export const globalInbox = new InboxStore();
