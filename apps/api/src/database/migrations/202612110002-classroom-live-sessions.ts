import { DataTypes, type QueryInterface } from 'sequelize';

/** Tạo bảng lưu trạng thái phòng code trực tiếp (Live IDE) theo từng lớp học. */
export async function up({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.createTable('classroom_live_sessions', {
    classroom_id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
      references: { model: 'classrooms', key: 'id' },
      onDelete: 'CASCADE',
    },
    status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'ended' },
    title: { type: DataTypes.STRING(160), allowNull: false, defaultValue: 'Phiên code trực tiếp' },
    problem_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'problems', key: 'id' },
      onDelete: 'SET NULL',
    },
    code: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
    yjs_state: { type: DataTypes.TEXT, allowNull: true },
    editor_user_ids: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    last_run_output: { type: DataTypes.JSONB, allowNull: true },
    started_by: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'profiles', key: 'id' },
      onDelete: 'SET NULL',
    },
    created_at: { type: DataTypes.DATE, allowNull: false },
    updated_at: { type: DataTypes.DATE, allowNull: false },
  });
  await query.sequelize.query(
    `DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'classroom_live_sessions_status_check') THEN
        ALTER TABLE classroom_live_sessions ADD CONSTRAINT classroom_live_sessions_status_check CHECK (status IN ('active','ended'));
      END IF;
    END $$;`,
  );
  await query.sequelize.query('ALTER TABLE classroom_live_sessions ENABLE ROW LEVEL SECURITY');
}

export async function down({ context: query }: { context: QueryInterface }): Promise<void> {
  await query.dropTable('classroom_live_sessions');
}
