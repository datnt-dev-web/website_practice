import type {
  Classroom,
  ClassroomFileInput,
  ClassroomFileItem,
  ClassroomInput,
  ClassroomLiveRunResult,
  ClassroomLiveSession,
  ClassroomLiveSessionStartInput,
  ClassroomLiveSessionStateInput,
  ClassroomPracticeGradeResult,
  ClassroomPracticeInput,
  ClassroomProblemDraft,
  ClassroomProblemDraftSave,
  ClassroomPracticeSet,
  ClassroomPracticeSubmissionSnapshot,
  ClassroomResultsOverview,
  ClassroomStudentPracticeSubmission,
  ClassroomTopic,
  ClassroomTopicFilterInput,
  ClassroomTopicFilterState,
  ClassroomTopicOverview,
  ClassroomUpdate,
  PracticeQuestion,
  PracticeSubmissionReview,
  ProblemDraft,
} from '@starter/shared';

export type MemberStatus = 'pending' | 'active' | 'rejected' | 'removed';
export type ClassroomRecord = Omit<Classroom, 'memberStatus'> & { joinCodeHash: string };
export type ClassroomMember = { userId: string; email: string; status: MemberStatus; joinedAt: string | null; removedReason: string | null };
export type ClassroomPracticeRecord = Omit<ClassroomPracticeSet, 'questions'> & { questions: PracticeQuestion[] };

export interface ClassroomRepository {
  list(userId: string): Promise<ClassroomRecord[]>;
  find(id: string): Promise<ClassroomRecord | null>;
  findByCodeHash(hash: string): Promise<ClassroomRecord | null>;
  create(ownerId: string, input: ClassroomInput, hash: string): Promise<ClassroomRecord>;
  update(id: string, input: ClassroomUpdate): Promise<ClassroomRecord>;
  rotateCode(id: string, hash: string): Promise<void>;
  memberStatus(id: string, userId: string): Promise<MemberStatus | null>;
  join(id: string, userId: string, status: 'pending' | 'active', codeHash: string): Promise<MemberStatus | null>;
  members(id: string): Promise<ClassroomMember[]>;
  changeMember(actorId: string, id: string, userId: string, status: 'active' | 'rejected' | 'removed', reason: string | null): Promise<'updated' | 'unchanged' | 'invalid' | 'missing'>;
  listFiles(classroomId: string): Promise<ClassroomFileItem[]>;
  findFile(classroomId: string, fileId: string): Promise<ClassroomFileItem | null>;
  createFile(classroomId: string, ownerId: string, input: ClassroomFileInput): Promise<ClassroomFileItem>;
  deleteFile(classroomId: string, fileId: string): Promise<boolean>;
  listPracticeSets(classroomId: string): Promise<ClassroomPracticeRecord[]>;
  findPracticeSet(classroomId: string, setId: string): Promise<ClassroomPracticeRecord | null>;
  problemsBelongToClassroom(classroomId: string, problemIds: string[]): Promise<boolean>;
  createPracticeSet(classroomId: string, ownerId: string, input: ClassroomPracticeInput): Promise<ClassroomPracticeRecord>;
  updatePracticeSet(classroomId: string, setId: string, input: ClassroomPracticeInput): Promise<ClassroomPracticeRecord | null>;
  deletePracticeSet(classroomId: string, setId: string): Promise<boolean>;
  findPublishedProblemDraft(problemId: string): Promise<ProblemDraft | null>;
  listPracticeSubmissions(classroomId: string, userId: string): Promise<Map<string, ClassroomPracticeSubmissionSnapshot>>;
  countPracticeSubmissionsForUser(practiceSetId: string, userId: string): Promise<number>;
  findPracticeSubmissionForUser(practiceSetId: string, userId: string): Promise<PracticeSubmissionReview | null>;
  listPracticeSetStudentSubmissions(classroomId: string, setId: string): Promise<ClassroomStudentPracticeSubmission[]>;
  gradePracticeSubmission(
    classroomId: string,
    setId: string,
    submissionId: string,
    actorId: string,
    teacherScore: number | null,
    teacherFeedback: string,
  ): Promise<ClassroomStudentPracticeSubmission | null>;
  getResultsOverview(classroomId: string): Promise<ClassroomResultsOverview>;
  savePracticeSubmission(input: {
    practiceSetId: string;
    classroomId: string;
    userId: string;
    mcqAnswers: Record<string, number>;
    essayCodes: Record<string, string>;
    result: ClassroomPracticeGradeResult;
  }): Promise<void>;
  getTopicOverview(classroomId: string, includeUnpublished: boolean): Promise<ClassroomTopicOverview>;
  createTopic(classroomId: string, actorId: string, name: string): Promise<ClassroomTopic>;
  renameTopic(classroomId: string, topicId: string, name: string): Promise<ClassroomTopic | null>;
  deleteTopic(classroomId: string, topicId: string): Promise<boolean>;
  assignProblemToTopic(
    classroomId: string,
    problemId: string,
    topicId: string | null,
    actorId: string,
    isAdmin: boolean,
  ): Promise<void>;
  removeProblemFromClassroom(
    classroomId: string,
    problemId: string,
    actorId: string,
    isAdmin: boolean,
  ): Promise<boolean>;
  getTopicFilter(classroomId: string, userId: string): Promise<ClassroomTopicFilterState>;
  saveTopicFilter(
    classroomId: string,
    userId: string,
    input: ClassroomTopicFilterInput,
  ): Promise<ClassroomTopicFilterState>;
  getLiveSession(classroomId: string): Promise<ClassroomLiveSession>;
  startLiveSession(
    classroomId: string,
    actorId: string,
    input: ClassroomLiveSessionStartInput,
    initialCode?: string,
  ): Promise<ClassroomLiveSession>;
  endLiveSession(classroomId: string): Promise<ClassroomLiveSession>;
  updateLiveSessionPermissions(classroomId: string, editorUserIds: string[]): Promise<ClassroomLiveSession>;
  saveLiveSessionState(classroomId: string, input: ClassroomLiveSessionStateInput): Promise<ClassroomLiveSession>;
  saveLiveSessionRunResult(classroomId: string, result: ClassroomLiveRunResult): Promise<ClassroomLiveSession>;
  findProblemDraft(classroomId: string, problemId: string, userId: string): Promise<ClassroomProblemDraft | null>;
  upsertProblemDraft(
    classroomId: string,
    problemId: string,
    userId: string,
    input: ClassroomProblemDraftSave,
  ): Promise<ClassroomProblemDraft>;
  /** Chỉ trả bản nháp của thành viên active và không kèm yjsState để payload nhẹ. */
  listProblemDrafts(classroomId: string, problemIds: string[]): Promise<ClassroomProblemDraft[]>;
}
