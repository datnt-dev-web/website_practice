import { ClassroomProblemOverview } from '../../../../../features/classrooms/classroom-problem-overview';

export default async function ClassroomOverviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ focus?: string }>;
}) {
  const [{ id }, { focus }] = await Promise.all([params, searchParams]);
  return <ClassroomProblemOverview key={`${id}:${focus ?? ''}`} classroomId={id} focus={focus} />;
}
