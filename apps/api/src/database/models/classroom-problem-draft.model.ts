import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type Sequelize } from 'sequelize';

/** Lưu bản nháp code (và trạng thái Yjs) của mỗi học sinh cho từng bài tập trong lớp. */
export class ClassroomProblemDraftModel extends Model<
  InferAttributes<ClassroomProblemDraftModel>,
  InferCreationAttributes<ClassroomProblemDraftModel>
> {
  declare classroomId: string;
  declare problemId: string;
  declare userId: string;
  declare code: CreationOptional<string>;
  declare yjsState: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initClassroomProblemDraftModel(sequelize: Sequelize): void {
  ClassroomProblemDraftModel.init(
    {
      classroomId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'classroom_id' },
      problemId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'problem_id' },
      userId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'user_id' },
      code: { type: DataTypes.TEXT, allowNull: false, defaultValue: '' },
      yjsState: { type: DataTypes.TEXT, allowNull: true, field: 'yjs_state' },
      createdAt: { type: DataTypes.DATE, field: 'created_at' },
      updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
    },
    { sequelize, tableName: 'classroom_problem_drafts', underscored: true },
  );
}
