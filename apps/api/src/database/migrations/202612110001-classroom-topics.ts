import { DataTypes, type QueryInterface } from 'sequelize';

/** Tạo bảng chủ đề theo lớp học, liên kết chủ đề vào bài tập của lớp và lưu bộ lọc chủ đề theo người dùng. */
export async function up({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.createTable('classroom_topics', {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    classroom_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: 'classrooms', key: 'id' },
      onDelete: 'CASCADE',
    },
    name: { type: DataTypes.STRING(80), allowNull: false },
    sort_order: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    created_by: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: 'profiles', key: 'id' },
      onDelete: 'RESTRICT',
    },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await query.sequelize.query(
    'CREATE INDEX IF NOT EXISTS classroom_topics_classroom_id_sort_order_created_at ON classroom_topics (classroom_id, sort_order, created_at)',
  );
  await query.sequelize.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS classroom_topics_classroom_name_unique ON classroom_topics (classroom_id, LOWER(name))',
  );
  await query.sequelize.query('ALTER TABLE classroom_topics ENABLE ROW LEVEL SECURITY');

  const problemClassrooms = await query.describeTable('problem_classrooms');
  if (!problemClassrooms.topic_id) {
    await query.addColumn('problem_classrooms', 'topic_id', {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'classroom_topics', key: 'id' },
      onDelete: 'SET NULL',
    });
  }
  await query.sequelize.query(
    'CREATE INDEX IF NOT EXISTS problem_classrooms_classroom_id_topic_id ON problem_classrooms (classroom_id, topic_id)',
  );

  await query.createTable('classroom_topic_filters', {
    classroom_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'classrooms', key: 'id' },
      onDelete: 'CASCADE',
    },
    user_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'profiles', key: 'id' },
      onDelete: 'CASCADE',
    },
    mode: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'all' },
    selected_topic_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'classroom_topics', key: 'id' },
      onDelete: 'SET NULL',
    },
    search_text: { type: DataTypes.STRING(80), allowNull: false, defaultValue: '' },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await query.sequelize.query(
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'classroom_topic_filters_mode_check') THEN
        ALTER TABLE classroom_topic_filters ADD CONSTRAINT classroom_topic_filters_mode_check CHECK (mode IN ('all','topic','unassigned'));
      END IF;
    END $$;`,
  );
  await query.sequelize.query('ALTER TABLE classroom_topic_filters ENABLE ROW LEVEL SECURITY');
}

export async function down({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.dropTable('classroom_topic_filters');
  await query.removeColumn('problem_classrooms', 'topic_id');
  await query.dropTable('classroom_topics');
}
