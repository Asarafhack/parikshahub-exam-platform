export interface Clock {
  now(): Date;
  timestampMs(): number;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
  timestampMs(): number {
    return Date.now();
  }
}

export class MutableClock implements Clock {
  private currentMs: number;

  constructor(initialTime: Date | number = Date.now()) {
    this.currentMs = typeof initialTime === 'number' ? initialTime : initialTime.getTime();
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  timestampMs(): number {
    return this.currentMs;
  }

  setNow(date: Date | number): void {
    this.currentMs = typeof date === 'number' ? date : date.getTime();
  }

  advanceMs(ms: number): void {
    this.currentMs += ms;
  }
}

export const globalClock = new MutableClock();
