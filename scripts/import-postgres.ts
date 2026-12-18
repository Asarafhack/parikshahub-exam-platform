/**
 * Reproducible PostgreSQL 900K Batch Importer
 * Usage (requires running PostgreSQL + migrated Prisma schemas):
 *   DATABASE_URL=postgresql://pariksha:pariksha_pass@localhost:5432/parikshahub npm run seed:scale:pg
 */
import fs from 'node:fs';
import readline from 'node:readline';
import path from 'node:path';

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error('DATABASE_URL is not set. Start PostgreSQL via Docker Compose and set DATABASE_URL.');
    process.exit(1);
  }

  const inputPath = path.resolve(process.cwd(), 'data', 'synthetic-900000.ndjson');
  if (!fs.existsSync(inputPath)) {
    console.error(`Missing ${inputPath}. Run: npm run seed:scale -- --count=900000`);
    process.exit(1);
  }

  const prismaPkg = '@prisma/client';
  const { PrismaClient } = (await import(prismaPkg)) as {
    PrismaClient: new () => {
      candidate: { createMany: (args: { data: unknown[]; skipDuplicates: boolean }) => Promise<unknown> };
      $disconnect: () => Promise<void>;
    };
  };
  const prisma = new PrismaClient();
  const rl = readline.createInterface({ input: fs.createReadStream(inputPath), crlfDelay: Infinity });

  const batchSize = 5000;
  let batch: Array<{
    id: string;
    email: string;
    phone: string;
    passwordHash: string;
    role: string;
  }> = [];
  let totalImported = 0;
  const start = Date.now();

  for await (const line of rl) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line) as { candidateId: string; email: string };
    batch.push({
      id: rec.candidateId,
      email: rec.email,
      phone: `900${rec.candidateId.slice(-7)}`,
      passwordHash: 'synthetic-scrypt-placeholder',
      role: 'CANDIDATE',
    });

    if (batch.length >= batchSize) {
      await prisma.candidate.createMany({ data: batch, skipDuplicates: true });
      totalImported += batch.length;
      batch = [];
    }
  }

  if (batch.length > 0) {
    await prisma.candidate.createMany({ data: batch, skipDuplicates: true });
    totalImported += batch.length;
  }

  await prisma.$disconnect();
  console.log(JSON.stringify({ importedCandidates: totalImported, durationMs: Date.now() - start }, null, 2));
}

main();
