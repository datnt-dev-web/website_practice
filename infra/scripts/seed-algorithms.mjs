/**
 * Script nạp 5 mô phỏng thuật toán luồng chạy HTML tự chứa vào bảng `algorithms`
 * (Sắp xếp nổi bọt, Sắp xếp chọn, Sắp xếp đổi chỗ trực tiếp, Tìm kiếm tuần tự, Tìm kiếm nhị phân).
 */

import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { algorithmInputSchema } from '@starter/shared';
import { buildAlgorithmsLibrary } from '../algorithms/library.mjs';

const requireApi = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { Client } = requireApi('pg');

if (!process.env.DATABASE_URL) {
  console.error('Cần DATABASE_URL trong .env để seed thư viện thuật toán.');
  process.exit(1);
}

const shouldUpdate = process.argv.includes('--update');

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  ...(process.env.DATABASE_SSL === 'true' ? { ssl: { require: true, rejectUnauthorized: true } } : {}),
});

try {
  await client.connect();
  const ownerResult = await client.query(
    `SELECT p.id
     FROM profiles p
     LEFT JOIN user_roles r ON r.user_id = p.id
     WHERE p.role = 'admin' OR r.role = 'admin' OR r.role = 'teacher'
     ORDER BY (p.role = 'admin' OR r.role = 'admin') DESC, p.created_at ASC
     LIMIT 1`,
  );
  const ownerId = ownerResult.rows[0]?.id;
  if (!ownerId) {
    throw new Error('Không tìm thấy tài khoản admin hoặc giáo viên trong bảng profiles.');
  }

  const algorithms = buildAlgorithmsLibrary();
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  await client.query('BEGIN');
  for (const rawItem of algorithms) {
    const item = algorithmInputSchema.parse(rawItem);
    const existing = await client.query(
      'SELECT id FROM algorithms WHERE LOWER(file_name) = LOWER($1) LIMIT 1',
      [item.fileName],
    );

    if (existing.rowCount === 0) {
      await client.query(
        `INSERT INTO algorithms (id, owner_id, title, topic, description, file_name, html_content, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())`,
        [randomUUID(), ownerId, item.title, item.topic, item.description, item.fileName, item.htmlContent],
      );
      inserted += 1;
    } else if (shouldUpdate) {
      await client.query(
        `UPDATE algorithms
         SET title = $2, topic = $3, description = $4, file_name = $5, html_content = $6, updated_at = NOW()
         WHERE id = $1`,
        [existing.rows[0].id, item.title, item.topic, item.description, item.fileName, item.htmlContent],
      );
      updated += 1;
    } else {
      skipped += 1;
    }
  }
  await client.query('COMMIT');
  console.log(
    `Seed thư viện thuật toán hoàn tất: thêm ${inserted}, cập nhật ${updated}, bỏ qua ${skipped} (ownerId=${ownerId}).`,
  );
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Lỗi seed thư viện thuật toán:', error);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
