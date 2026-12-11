import { Suspense } from 'react';
import { TeacherProblemManager } from '../../../../features/problems/teacher-problem-manager';

export default function TeacherProblemsPage() {
  return (
    <Suspense>
      <TeacherProblemManager />
    </Suspense>
  );
}
