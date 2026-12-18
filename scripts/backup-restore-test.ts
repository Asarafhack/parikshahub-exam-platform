import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function hashDir(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(out, hashDir(full));
    } else {
      const rel = path.relative(dir, full);
      out[rel] = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    }
  }
  return out;
}

async function main() {
  const tmpRoot = path.resolve(process.cwd(), 'data', 'dr-test');
  const sourceDir = path.join(tmpRoot, 'source-store');
  const backupDir = path.join(tmpRoot, 'backup-snapshot');
  const restoreDir = path.join(tmpRoot, 'restored-store');

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.mkdirSync(path.join(sourceDir, 'admit-cards'), { recursive: true });
  fs.mkdirSync(path.join(sourceDir, 'sheets'), { recursive: true });

  // 1. Seed disposable source artifacts (PDF admit card + OMR sheet + audit snapshot)
  fs.writeFileSync(path.join(sourceDir, 'admit-cards', 'c1-v1.pdf'), '%PDF-1.4\n%%EOF');
  fs.writeFileSync(path.join(sourceDir, 'sheets', 's1.png'), 'synthetic-sheet-bytes');
  fs.writeFileSync(path.join(sourceDir, 'audit-history.json'), JSON.stringify([{ rev: 1, hash: 'abc123' }]));
  const originalHashes = hashDir(sourceDir);

  // 2. Create backup snapshot
  fs.cpSync(sourceDir, backupDir, { recursive: true });

  // 3. Simulate disaster (wipe source directory)
  fs.rmSync(sourceDir, { recursive: true, force: true });
  if (fs.existsSync(sourceDir)) throw new Error('Disaster simulation failed');

  // 4. Restore into clean disposable target & verify SHA-256 checksums match 100%
  fs.cpSync(backupDir, restoreDir, { recursive: true });
  const restoredHashes = hashDir(restoreDir);

  if (JSON.stringify(originalHashes) !== JSON.stringify(restoredHashes)) {
    throw new Error('Backup restore checksum mismatch!');
  }

  fs.rmSync(tmpRoot, { recursive: true, force: true });
  console.log(
    JSON.stringify(
      {
        status: 'BACKUP_RESTORE_VERIFIED',
        filesVerified: Object.keys(restoredHashes).length,
        checksumsMatched: true,
      },
      null,
      2
    )
  );
}

main();
