import fs from 'node:fs';
import path from 'node:path';

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  const countArg = process.argv.find((a) => a.startsWith('--count='));
  const seedArg = process.argv.find((a) => a.startsWith('--seed='));
  const count = countArg ? Number(countArg.split('=')[1]) : 900_000;
  const seed = seedArg ? Number(seedArg.split('=')[1]) : 42;
  const batchSize = 10_000;

  const outDir = path.resolve(process.cwd(), 'data');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `synthetic-${count}.ndjson`);
  const stream = fs.createWriteStream(outFile, { encoding: 'utf-8' });
  const rand = mulberry32(seed);

  const start = Date.now();
  const centres = Array.from({ length: 450 }, (_, i) => ({
    id: `CTR-${String(i + 1).padStart(3, '0')}`,
    districtId: `DIST-${(i % 30) + 1}`,
    totalSeats: 200 + Math.floor(rand() * 1001), // 200..1200
  }));

  const statuses = ['SUBMITTED', 'ALLOCATED', 'PENDING_PAYMENT', 'DRAFT'];
  let written = 0;

  for (let offset = 0; offset < count; offset += batchSize) {
    const end = Math.min(offset + batchSize, count);
    let chunk = '';
    for (let i = offset; i < end; i++) {
      const d1 = Math.floor(rand() * 30) + 1;
      const d2 = ((d1 + Math.floor(rand() * 29)) % 30) + 1;
      const d3 = ((d2 + Math.floor(rand() * 29)) % 30) + 1;
      const rec = {
        candidateId: `SYN-${String(i + 1).padStart(7, '0')}`,
        email: `candidate.${i + 1}@synthetic.parikshahub.invalid`,
        pref1DistrictId: `DIST-${d1}`,
        pref2DistrictId: `DIST-${d2}`,
        pref3DistrictId: `DIST-${d3}`,
        requiresGroundFloor: rand() < 0.04,
        requiresScribe: rand() < 0.015,
        feeWaiverEligible: rand() < 0.18,
        status: statuses[Math.floor(rand() * statuses.length)],
        shiftNumber: (i % 3) + 1,
        rawScore: Number(((rand() * 150) - 10).toFixed(2)),
      };
      chunk += JSON.stringify(rec) + '\n';
      written += 1;
    }
    if (!stream.write(chunk)) {
      await new Promise<void>((resolve) => stream.once('drain', resolve));
    }
  }

  await new Promise<void>((resolve) => stream.end(resolve));
  const stats = fs.statSync(outFile);
  const durationMs = Date.now() - start;

  console.log(
    JSON.stringify(
      {
        status: 'SEED_SCALE_COMPLETE',
        seed,
        centresGenerated: centres.length,
        candidatesWritten: written,
        outputFile: outFile,
        fileSizeMb: Number((stats.size / (1024 * 1024)).toFixed(2)),
        durationMs,
        peakRssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1)),
      },
      null,
      2
    )
  );
}

main();
