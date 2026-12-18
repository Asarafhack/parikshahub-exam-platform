import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createResultApp, resultRepo } from '../services/results/src/index.js';
import { globalClock } from '@parikshahub/shared';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx]!;
}

function httpGet(agent: http.Agent, port: number, reqPath: string): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { hostname: '127.0.0.1', port, path: reqPath, method: 'GET', agent },
      (res) => {
        res.resume();
        res.on('end', () => resolve({ status: res.statusCode ?? 500 }));
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runStage(name: string, port: number, reqPath: string, concurrency: number, durationMs: number) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: concurrency });
  const latencies: number[] = [];
  const errorBreakdown: Record<string, number> = {};
  let errors = 0;
  let total = 0;
  const endAt = Date.now() + durationMs;

  async function worker() {
    while (Date.now() < endAt) {
      const t0 = performance.now();
      try {
        const res = await httpGet(agent, port, reqPath);
        if (res.status >= 400) {
          errors += 1;
          const k = `http_${res.status}`;
          errorBreakdown[k] = (errorBreakdown[k] ?? 0) + 1;
        }
      } catch (err) {
        errors += 1;
        const k = err instanceof Error ? err.message : 'socket_error';
        errorBreakdown[k] = (errorBreakdown[k] ?? 0) + 1;
      }
      latencies.push(performance.now() - t0);
      total += 1;
    }
  }

  const start = Date.now();
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const elapsedSec = (Date.now() - start) / 1000;
  agent.destroy();
  latencies.sort((a, b) => a - b);

  return {
    stage: name,
    virtualUsers: concurrency,
    durationSec: Number(elapsedSec.toFixed(2)),
    totalRequests: total,
    rps: Number((total / elapsedSec).toFixed(1)),
    avgLatencyMs: Number((latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length)).toFixed(2)),
    p50LatencyMs: Number(percentile(latencies, 50).toFixed(2)),
    p95LatencyMs: Number(percentile(latencies, 95).toFixed(2)),
    p99LatencyMs: Number(percentile(latencies, 99).toFixed(2)),
    errorRate: Number((errors / Math.max(1, total)).toFixed(4)),
    errorBreakdown,
    memoryMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
  };
}

async function main() {
  process.env.LOG_SILENT = 'true';
  const nowIso = globalClock.now().toISOString();
  const snaps = Array.from({ length: 1000 }, (_, i) => ({
    id: `s-${i}`,
    revisionNumber: 1,
    candidateId: `C-${i}`,
    rank: i + 1,
    rawScore: 150 - i * 0.1,
    normalisedScore: 150 - i * 0.1,
    wrongCount: i % 5,
    correctCount: 120,
    blankCount: 10,
    droppedContribution: 0,
    dob: '1998-01-01',
    departmentCode: `DEPT-${(i % 40) + 1}`,
    isSelected: i < 500,
    answerKeyVersion: 1,
    normalisationVersion: 1,
  }));
  resultRepo.revisions.push({
    revisionNumber: 1,
    reason: 'Load test dataset (1,000 candidates)',
    scheduledPublishAt: nowIso,
    publishedAt: nowIso,
    isPublished: true,
    snapshots: snaps,
  });
  resultRepo.meritListCache = snaps;

  const app = createResultApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1', backlog: 1024 }, resolve));
  const addr = server.address() as { port: number };

  console.log(`Running keep-alive result lookup load test (1,000 candidates) on port ${addr.port}...`);
  const stages = [
    await runStage('cold_warmup_25vu_full', addr.port, '/results/merit-list', 25, 1500),
    await runStage('warm_100vu_full', addr.port, '/results/merit-list', 100, 2000),
    await runStage('peak_250vu_full', addr.port, '/results/merit-list', 250, 2000),
    await runStage('peak_250vu_paginated_50', addr.port, '/results/merit-list?limit=50&offset=0', 250, 2000),
  ];

  server.close();
  const report = {
    measuredAt: new Date().toISOString(),
    environment: `Node ${process.version} on ${process.platform} (${process.arch})`,
    datasetSize: snaps.length,
    stages,
  };

  fs.writeFileSync(path.resolve(process.cwd(), 'load-tests', 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main();
