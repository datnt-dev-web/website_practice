import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type Sequelize } from 'sequelize';
import type { ClassroomLiveRunResult } from '@starter/shared';

/** Lưu phiên code trực tiếp (Live IDE) và trạng thái CRDT Yjs của mỗi lớp học. */
export class ClassroomLiveSessionModel extends Model<
  InferAttributes<ClassroomLiveSessionModel>,
  InferCreationAttributes<ClassroomLiveSessionModel>
> {
  declare classroomId: string;
  declare status: CreationOptional<'active' | 'ended'>;
  declare title: CreationOptional<string>;
  declare problemId: CreationOptional<string | null>;
  declare code: CreationOptional<string>;
  declare yjsState: CreationOptional<string | null>;
  declare editorUserIds: CreationOptional<string[]>;
  declare lastRunOutput: CreationOptional<ClassroomLiveRunResult | null>;
  declare startedBy: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initClassroomLiveSessionModel(sequelize: Sequelize): void {
  ClassroomLiveSessionModel.init(
    {
      classroomId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'classroom_id' },
      status: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'ended' },
      title: { type: DataTypes.STRING(160), allowNull: false, defaultValue: 'Phiên code trực tiếp' },
      problemId: { type: DataTypes.UUID, allowNull: true, field: 'problem_id' },
      code: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
      yjsState: { type: DataTypes.TEXT, allowNull: true, field: 'yjs_state' },
      editorUserIds: { type: DataTypes.JSONB, allowNull: false, defaultValue: [], field: 'editor_user_ids' },
      lastRunOutput: { type: DataTypes.JSONB, allowNull: true, field: 'last_run_output' },
      startedBy: { type: DataTypes.UUID, allowNull: true, field: 'started_by' },
      createdAt: { type: DataTypes.DATE, field: 'created_at' },
      updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
    },
    { sequelize, tableName: 'classroom_live_sessions', underscored: true },
  );
}
