import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type Sequelize } from 'sequelize';

/** Trạng thái bộ lọc chủ đề đã lưu theo từng người dùng trong mỗi lớp học. */
export class ClassroomTopicFilterModel extends Model<
  InferAttributes<ClassroomTopicFilterModel>,
  InferCreationAttributes<ClassroomTopicFilterModel>
> {
  declare classroomId: string;
  declare userId: string;
  declare mode: CreationOptional<'all' | 'topic' | 'unassigned'>;
  declare selectedTopicId: CreationOptional<string | null>;
  declare searchText: CreationOptional<string>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

export function initClassroomTopicFilterModel(sequelize: Sequelize): void {
  ClassroomTopicFilterModel.init(
    {
      classroomId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'classroom_id' },
      userId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'user_id' },
      mode: { type: DataTypes.STRING(16), allowNull: false, defaultValue: 'all' },
      selectedTopicId: { type: DataTypes.UUID, allowNull: true, field: 'selected_topic_id' },
      searchText: { type: DataTypes.STRING(80), allowNull: false, defaultValue: '', field: 'search_text' },
      createdAt: { type: DataTypes.DATE, field: 'created_at' },
      updatedAt: { type: DataTypes.DATE, field: 'updated_at' },
    },
    { sequelize, tableName: 'classroom_topic_filters', underscored: true },
  );
}
