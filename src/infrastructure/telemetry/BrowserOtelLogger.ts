import type { TelemetryEvent, TelemetryPort } from '../../application/ports';

export class BrowserOtelLogger implements TelemetryPort {
  private readonly events: TelemetryEvent[] = [];

  createTraceId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `trace-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  record(event: TelemetryEvent): void {
    this.events.push(event);
    if (this.events.length > 200) {
      this.events.shift();
    }
    const payload = {
      timestamp: new Date().toISOString(),
      service: 'parallax-studio-web',
      ...event,
    };
    if (event.status === 'error') {
      console.error(JSON.stringify(payload));
    } else {
      console.info(JSON.stringify(payload));
    }
  }

  getRecentEvents(): readonly TelemetryEvent[] {
    return this.events;
  }
}
