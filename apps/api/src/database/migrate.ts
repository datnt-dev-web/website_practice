import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { Umzug, SequelizeStorage } from 'umzug';
import { createDatabase } from './sequelize.js';

const database = createDatabase();
if (!database) throw new Error('DATABASE_URL is required for migrations');
const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
const directory = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(directory, 'migrations');
const migrator = new Umzug({
  migrations: { glob: join(migrationsDir, `*.${extension}`).replaceAll('\\', '/') },
  context: database.getQueryInterface(),
  storage: new SequelizeStorage({ sequelize: database }),
  logger: console,
});

/** Đồng bộ tên migration giữa bản .ts (dev) và .js (dist/docker) trong SequelizeMeta để tránh chạy lại từ đầu. */
async function syncMigrationExtensions(): Promise<void> {
  const existingFiles = new Set(
    (await readdir(migrationsDir))
      .filter((file) => file.endsWith(`.${extension}`))
      .map((file) => file.slice(0, -(extension.length + 1))),
  );
  let rows: Array<{ name: string }> = [];
  try {
    const [result] = await database!.query('SELECT name FROM "SequelizeMeta"');
    rows = result as Array<{ name: string }>;
  } catch {
    return;
  }
  const recorded = new Set(rows.map((row) => row.name));
  for (const row of rows) {
    const baseName = row.name.replace(/\.(ts|js)$/, '');
    const targetName = `${baseName}.${extension}`;
    if (existingFiles.has(baseName) && !recorded.has(targetName)) {
      await database!.query('INSERT INTO "SequelizeMeta" (name) VALUES ($1) ON CONFLICT DO NOTHING', {
        bind: [targetName],
      });
      recorded.add(targetName);
    }
  }
}

try {
  await database.authenticate();
  await syncMigrationExtensions();
  await migrator.up();
} catch (error) {
  // In gọn lỗi gốc thay vì để Node dump toàn bộ object QueryInterface làm trôi thông báo lỗi.
  const cause = error instanceof Error && 'cause' in error ? (error as { cause?: unknown }).cause : undefined;
  console.error('Migration failed:', error instanceof Error ? error.message : String(error));
  if (cause) {
    console.error('Cause:', cause instanceof Error ? cause.message : String(cause));
  }
  process.exitCode = 1;
} finally {
  await database.close();
}
