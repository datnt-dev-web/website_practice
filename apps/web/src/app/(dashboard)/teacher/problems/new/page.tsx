import { ProblemStudio } from '../../../../../features/problems/problem-studio';

export default async function NewProblemPage({
  searchParams,
}: {
  searchParams: Promise<{ classroomId?: string; topicId?: string }>;
}) {
  const { classroomId, topicId } = await searchParams;
  return <ProblemStudio initialClassroomId={classroomId} initialTopicId={topicId} />;
}
