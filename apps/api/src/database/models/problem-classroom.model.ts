import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes, type Sequelize } from 'sequelize';

export class ProblemClassroomModel extends Model<InferAttributes<ProblemClassroomModel>, InferCreationAttributes<ProblemClassroomModel>> {
  declare problemId: string;
  declare classroomId: string;
  declare topicId: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
}

export function initProblemClassroomModel(sequelize: Sequelize): void {
  ProblemClassroomModel.init({
    problemId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'problem_id' },
    classroomId: { type: DataTypes.UUID, primaryKey: true, allowNull: false, field: 'classroom_id' },
    topicId: { type: DataTypes.UUID, allowNull: true, field: 'topic_id' },
    createdAt: { type: DataTypes.DATE, field: 'created_at' },
  }, { sequelize, tableName: 'problem_classrooms', underscored: true, updatedAt: false });
}
