import type { ProblemDraft, ProblemListQuery, ProblemPage, ProblemRunResult, ProblemSubmissionSummary, ProblemSummary } from '@starter/shared';

export type ProblemRecord = ProblemSummary & { classroomId: string | null };

export interface ProblemRepository {
  list(userId: string, isAdmin: boolean, query: ProblemListQuery): Promise<ProblemPage>;
  topics(userId: string, isAdmin: boolean, query: ProblemListQuery): Promise<string[]>;
  find(identifier: string): Promise<ProblemRecord | null>;
  revision(problemId: string, version: number): Promise<ProblemDraft | null>;
  assignedClassroomIds(problemId: string): Promise<string[]>;
  assignedClassroomTopics(problemId: string): Promise<Record<string, string | null>>;
  canMemberAccess(problemId: string, userId: string): Promise<boolean>;
  ownsClassroom(classroomId: string, userId: string): Promise<boolean>;
  activeClassroom(classroomId: string): Promise<boolean>;
  belongsToClassroom(classroomId: string, userId: string): Promise<boolean>;
  create(ownerId: string, draft: ProblemDraft): Promise<ProblemRecord>;
  save(id: string, expectedVersion: number, draft: ProblemDraft): Promise<ProblemRecord | 'conflict'>;
  publish(id: string, expectedVersion: number): Promise<ProblemRecord | 'conflict'>;
  archive(id: string): Promise<ProblemRecord>;
  createSubmission(input: { problemId: string; userId: string; code: string; result: ProblemRunResult }): Promise<ProblemSubmissionSummary>;
  listSubmissions(problemId: string, userId: string): Promise<ProblemSubmissionSummary[]>;
}
