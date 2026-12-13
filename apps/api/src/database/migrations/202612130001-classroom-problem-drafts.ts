import { DataTypes, type QueryInterface } from 'sequelize';

/** Tạo bảng lưu bản nháp code của từng học sinh theo bài tập trong lớp (tự động lưu lên máy chủ). */
export async function up({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.createTable('classroom_problem_drafts', {
    classroom_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'classrooms', key: 'id' },
      onDelete: 'CASCADE',
    },
    problem_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'problems', key: 'id' },
      onDelete: 'CASCADE',
    },
    user_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'profiles', key: 'id' },
      onDelete: 'CASCADE',
    },
    code: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
    yjs_state: { type: DataTypes.TEXT, allowNull: true },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await query.addIndex('classroom_problem_drafts', ['classroom_id', 'problem_id', 'updated_at'], {
    name: 'classroom_problem_drafts_classroom_problem_updated_idx',
  });
  await query.sequelize.query('ALTER TABLE classroom_problem_drafts ENABLE ROW LEVEL SECURITY');
}

export async function down({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.dropTable('classroom_problem_drafts');
}
