import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type Sequelize } from 'sequelize';

/** Chủ đề bài tập thuộc phạm vi từng lớp học. */
export class ClassroomTopicModel extends Model<
  InferAttributes<ClassroomTopicModel>,
  InferCreationAttributes<ClassroomTopicModel>
> {
  declare id: CreationOptional<string>;
  declare classroomId: string;
  declare name: string;
  declare sortOrder: CreationOptional<number>;
  declare createdBy: string;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initClassroomTopicModel(sequelize: Sequelize): void {
  ClassroomTopicModel.init(
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      classroomId: { type: DataTypes.UUID, allowNull: false, field: 'classroom_id' },
      name: { type: DataTypes.STRING(80), allowNull: false },
      sortOrder: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: 'sort_order' },
      createdBy: { type: DataTypes.UUID, allowNull: false, field: 'created_by' },
      createdAt: { type: DataTypes.DATE, field: 'created_at' },
      updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
    },
    { sequelize, tableName: 'classroom_topics', underscored: true },
  );
}
