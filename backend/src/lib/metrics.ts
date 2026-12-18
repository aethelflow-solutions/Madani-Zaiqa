export class MetricsRegistry {
  public httpRequestsTotal = 0;
  public httpRequestDurationMsTotal = 0;
  public ordersCreatedTotal = 0;
  private wsConnectionsFn: () => number = () => 0;
  private outboxPendingFn: () => number = () => 0;

  public bindSuppliers(suppliers: {
    wsActiveConnections: () => number;
    outboxPendingCount: () => number;
  }): void {
    this.wsConnectionsFn = suppliers.wsActiveConnections;
    this.outboxPendingFn = suppliers.outboxPendingCount;
  }

  public recordHttpRequest(durationMs: number): void {
    this.httpRequestsTotal += 1;
    this.httpRequestDurationMsTotal += Math.max(0, Math.round(durationMs));
  }

  public incrementOrdersCreated(): void {
    this.ordersCreatedTotal += 1;
  }

  public snapshot() {
    return {
      http_requests_total: this.httpRequestsTotal,
      http_request_duration_ms: this.httpRequestDurationMsTotal,
      ws_active_connections: this.wsConnectionsFn(),
      outbox_pending_count: this.outboxPendingFn(),
      orders_created_total: this.ordersCreatedTotal,
      uptime_seconds: Math.floor(process.uptime()),
    };
  }

  public toPrometheusText(): string {
    const snap = this.snapshot();
    return [
      '# TYPE http_requests_total counter',
      `http_requests_total ${snap.http_requests_total}`,
      '# TYPE http_request_duration_ms counter',
      `http_request_duration_ms ${snap.http_request_duration_ms}`,
      '# TYPE ws_active_connections gauge',
      `ws_active_connections ${snap.ws_active_connections}`,
      '# TYPE outbox_pending_count gauge',
      `outbox_pending_count ${snap.outbox_pending_count}`,
      '# TYPE orders_created_total counter',
      `orders_created_total ${snap.orders_created_total}`,
      '# TYPE uptime_seconds gauge',
      `uptime_seconds ${snap.uptime_seconds}`,
    ].join('\n');
  }
}
