/**
 * Script nạp bộ 12 bài ôn tập Python (Tin học 11) vào kho bài tập (tự chấm stdout)
 * và tạo 1 đề luyện tập tương ứng trong lớp học được chỉ định.
 */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { classroomPracticeInputSchema, problemDraftSchema } from '@starter/shared';

const requireApi = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { Client } = requireApi('pg');

function parseCliArgs(argv) {
  const options = {
    classCode: null,
    classroomId: null,
    dataset: null,
    set: null,
    all: false,
    update: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') {
      options.all = true;
    } else if (arg === '--update') {
      options.update = true;
    } else if (arg.startsWith('--class-code=')) {
      options.classCode = arg.slice('--class-code='.length).trim();
    } else if (arg === '--class-code' && argv[i + 1]) {
      options.classCode = argv[++i].trim();
    } else if (arg.startsWith('--classroom-id=')) {
      options.classroomId = arg.slice('--classroom-id='.length).trim();
    } else if (arg === '--classroom-id' && argv[i + 1]) {
      options.classroomId = argv[++i].trim();
    } else if (arg.startsWith('--dataset=')) {
      options.dataset = arg.slice('--dataset='.length).trim();
    } else if (arg === '--dataset' && argv[i + 1]) {
      options.dataset = argv[++i].trim();
    } else if (arg.startsWith('--set=')) {
      options.set = arg.slice('--set='.length).trim();
    } else if (arg === '--set' && argv[i + 1]) {
      options.set = argv[++i].trim();
    }
  }

  return options;
}

function buildTeacherSolution(fileName, title, code, note) {
  return {
    format: 'markdown',
    fileName,
    contentMd: [
      `## Đáp án tham khảo — ${title}`,
      '',
      note,
      '',
      '```python',
      code,
      '```',
    ].join('\n'),
  };
}

if (!process.env.DATABASE_URL) {
  console.error('Cần DATABASE_URL trong .env để chạy script seed.');
  process.exit(1);
}

const cli = parseCliArgs(process.argv.slice(2));
const datasetPath = cli.dataset
  ? pathToFileURL(resolve(process.cwd(), cli.dataset))
  : cli.set === '2'
    ? new URL('../data/de-on-tap-python-tin11-so-2.json', import.meta.url)
    : new URL('../data/de-on-tap-python-tin11.json', import.meta.url);
const rawDataset = JSON.parse(readFileSync(datasetPath, 'utf8'));

const client = new Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
  ...(process.env.DATABASE_SSL === 'true' ? { ssl: { require: true, rejectUnauthorized: true } } : {}),
});

try {
  await client.connect();

  let targetClassrooms = [];
  if (cli.classroomId) {
    const res = await client.query(
      'SELECT id, name, class_code, owner_id FROM classrooms WHERE id = $1 LIMIT 1',
      [cli.classroomId],
    );
    targetClassrooms = res.rows;
  } else if (cli.classCode) {
    const res = await client.query(
      'SELECT id, name, class_code, owner_id FROM classrooms WHERE LOWER(class_code) = LOWER($1) LIMIT 1',
      [cli.classCode],
    );
    targetClassrooms = res.rows;
  } else {
    const res = await client.query(
      "SELECT id, name, class_code, owner_id FROM classrooms WHERE status = 'active' ORDER BY created_at ASC",
    );
    if (cli.all || res.rows.length <= 1) {
      targetClassrooms = res.rows;
    } else {
      console.error('Tìm thấy nhiều lớp học đang hoạt động. Vui lòng chỉ định --class-code=<mã_lớp> hoặc --all:');
      for (const row of res.rows) {
        console.error(`  - ${row.class_code}: ${row.name} (${row.id})`);
      }
      process.exit(1);
    }
  }

  if (targetClassrooms.length === 0) {
    throw new Error('Không tìm thấy lớp học mục tiêu trong bảng classrooms.');
  }

  await client.query('BEGIN');

  for (const classroom of targetClassrooms) {
    const topicName = rawDataset.classroomTopicName || 'Ôn tập Python - Tin học 11';
    const existingTopic = await client.query(
      'SELECT id FROM classroom_topics WHERE classroom_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1',
      [classroom.id, topicName],
    );

    let topicId = existingTopic.rows[0]?.id;
    if (!topicId) {
      topicId = randomUUID();
      const maxOrderRes = await client.query(
        'SELECT COALESCE(MAX(sort_order), -1)::int AS max_order FROM classroom_topics WHERE classroom_id = $1',
        [classroom.id],
      );
      const nextOrder = (maxOrderRes.rows[0]?.max_order ?? -1) + 1;
      await client.query(
        `INSERT INTO classroom_topics (id, classroom_id, name, sort_order, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())`,
        [topicId, classroom.id, topicName, nextOrder, classroom.owner_id],
      );
    }

    const linkedQuestions = [];
    const linkedProblemIds = [];
    const activeSlugs = rawDataset.questions.map((question) => question.judgeSpec?.slug).filter(Boolean);
    let createdProblems = 0;
    let updatedProblems = 0;

    if (cli.update && activeSlugs.length > 0) {
      await client.query(
        `DELETE FROM problem_classrooms pc
         USING problems p
         WHERE pc.problem_id = p.id
           AND pc.classroom_id = $1
           AND pc.topic_id = $2
           AND p.slug LIKE 'tin11-bai-%'
           AND NOT (p.slug = ANY($3::text[]))`,
        [classroom.id, topicId, activeSlugs],
      );
    }

    for (const question of rawDataset.questions) {
      const spec = question.judgeSpec;
      if (!spec) {
        throw new Error(`Thiếu judgeSpec cho câu "${question.title}".`);
      }

      const existingProblem = await client.query(
        'SELECT id, current_version FROM problems WHERE slug = $1 LIMIT 1',
        [spec.slug],
      );

      let problemId = existingProblem.rows[0]?.id ?? randomUUID();

      const existingAssignments = existingProblem.rowCount > 0
        ? await client.query('SELECT classroom_id FROM problem_classrooms WHERE problem_id = $1', [problemId])
        : { rows: [] };
      const mergedClassroomIds = [
        ...new Set([classroom.id, ...existingAssignments.rows.map((row) => row.classroom_id)]),
      ];

      const draft = problemDraftSchema.parse({
        slug: spec.slug,
        title: question.title,
        contentMd: question.promptMd,
        difficulty: spec.difficulty,
        topic: spec.topic,
        tags: spec.tags,
        language: 'python',
        visibility: 'classroom',
        classroomId: classroom.id,
        classroomIds: mergedClassroomIds,
        classroomTopicIds: { [classroom.id]: topicId },
        judgeMode: spec.judgeMode,
        codeRules: spec.codeRules,
        starterCode: question.starterCode,
        referenceCode: spec.referenceCode,
        teacherSolution: buildTeacherSolution(
          `${spec.slug}.md`,
          question.title,
          spec.referenceCode,
          spec.solutionNote,
        ),
        tests: spec.tests,
      });

      if (existingProblem.rowCount === 0) {
        await client.query(
          `INSERT INTO problems (id, owner_id, slug, title, difficulty, topic, tags, visibility, classroom_id, status, current_version, published_version, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'classroom', $8, 'published', 1, 1, NOW(), NOW())`,
          [problemId, classroom.owner_id, draft.slug, draft.title, draft.difficulty, draft.topic, JSON.stringify(draft.tags), classroom.id],
        );
        await client.query(
          `INSERT INTO problem_revisions (id, problem_id, version, snapshot, created_at, updated_at)
           VALUES ($1, $2, 1, $3::jsonb, NOW(), NOW())`,
          [randomUUID(), problemId, JSON.stringify(draft)],
        );
        createdProblems += 1;
      } else if (cli.update) {
        const nextVersion = Number(existingProblem.rows[0].current_version) + 1;
        await client.query(
          `UPDATE problems
           SET title = $2, difficulty = $3, topic = $4, tags = $5::jsonb, status = 'published', current_version = $6, published_version = $6, updated_at = NOW()
           WHERE id = $1`,
          [problemId, draft.title, draft.difficulty, draft.topic, JSON.stringify(draft.tags), nextVersion],
        );
        await client.query(
          `INSERT INTO problem_revisions (id, problem_id, version, snapshot, created_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, NOW(), NOW())`,
          [randomUUID(), problemId, nextVersion, JSON.stringify(draft)],
        );
        updatedProblems += 1;
      }

      await client.query(
        `INSERT INTO problem_classrooms (problem_id, classroom_id, topic_id, created_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (problem_id, classroom_id) DO UPDATE SET topic_id = COALESCE(problem_classrooms.topic_id, EXCLUDED.topic_id)`,
        [problemId, classroom.id, topicId],
      );

      linkedProblemIds.push(problemId);
      linkedQuestions.push({
        id: question.id,
        type: 'essay',
        title: question.title,
        promptMd: question.promptMd,
        starterCode: question.starterCode,
        points: question.points,
        sourceProblemId: problemId,
      });
    }

    const practiceInput = classroomPracticeInputSchema.parse({
      title: rawDataset.title,
      description: rawDataset.description,
      durationMinutes: rawDataset.durationMinutes,
      status: rawDataset.status,
      dueAt: rawDataset.dueAt,
      maxAttempts: rawDataset.maxAttempts,
      problemIds: linkedProblemIds,
      questions: linkedQuestions,
    });

    const existingPractice = await client.query(
      'SELECT id FROM classroom_practice_sets WHERE classroom_id = $1 AND LOWER(title) = LOWER($2) LIMIT 1',
      [classroom.id, practiceInput.title],
    );

    let practiceAction = 'bỏ qua (đã tồn tại)';
    if (existingPractice.rowCount === 0) {
      await client.query(
        `INSERT INTO classroom_practice_sets (id, classroom_id, owner_id, title, description, duration_minutes, status, due_at, max_attempts, problem_ids, questions, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, NOW(), NOW())`,
        [
          randomUUID(),
          classroom.id,
          classroom.owner_id,
          practiceInput.title,
          practiceInput.description,
          practiceInput.durationMinutes,
          practiceInput.status,
          practiceInput.dueAt,
          practiceInput.maxAttempts,
          JSON.stringify(practiceInput.problemIds),
          JSON.stringify(practiceInput.questions),
        ],
      );
      practiceAction = 'đã tạo mới';
    } else if (cli.update) {
      await client.query(
        `UPDATE classroom_practice_sets
         SET description = $2, duration_minutes = $3, status = $4, problem_ids = $5::jsonb, questions = $6::jsonb, updated_at = NOW()
         WHERE id = $1`,
        [
          existingPractice.rows[0].id,
          practiceInput.description,
          practiceInput.durationMinutes,
          practiceInput.status,
          JSON.stringify(practiceInput.problemIds),
          JSON.stringify(practiceInput.questions),
        ],
      );
      practiceAction = 'đã cập nhật';
    }

    console.log(
      `Lớp [${classroom.class_code}] ${classroom.name}: bài tập (+${createdProblems} mới, ~${updatedProblems} cập nhật), đề luyện tập "${practiceInput.title}" -> ${practiceAction}.`,
    );
  }

  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Lỗi seed đề luyện tập Tin học 11:', error);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
