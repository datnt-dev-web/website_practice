export const openApiDocument = {
  openapi: '3.0.3',
  info: { title: 'Enterprise Starter API', version: '1.0.0' },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      DemoItem: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, title: { type: 'string' }, description: { type: 'string', nullable: true }, status: { type: 'string', enum: ['active', 'archived'] } } },
      DemoItemInput: { type: 'object', required: ['title'], properties: { title: { type: 'string', maxLength: 160 }, description: { type: 'string', nullable: true }, status: { type: 'string', enum: ['active', 'archived'] } } },
      ClassroomInput: { type: 'object', required: ['name', 'classCode', 'schoolYear'], properties: { name: { type: 'string', maxLength: 160 }, classCode: { type: 'string', maxLength: 32 }, schoolYear: { type: 'string', maxLength: 20 }, description: { type: 'string', nullable: true }, joinPolicy: { type: 'string', enum: ['open', 'approval'] } } },
      Classroom: { type: 'object', properties: { id: { type: 'string', format: 'uuid' }, ownerId: { type: 'string', format: 'uuid' }, name: { type: 'string' }, classCode: { type: 'string' }, schoolYear: { type: 'string' }, description: { type: 'string', nullable: true }, joinPolicy: { type: 'string', enum: ['open', 'approval'] }, status: { type: 'string', enum: ['active', 'archived'] }, memberStatus: { type: 'string', enum: ['owner', 'pending', 'active'] } } },
      ProblemDraft: { type: 'object', required: ['slug', 'title', 'contentMd', 'difficulty', 'topic', 'language', 'visibility', 'judgeMode'], properties: { slug: { type: 'string' }, title: { type: 'string' }, contentMd: { type: 'string' }, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] }, topic: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, language: { type: 'string', enum: ['python'] }, visibility: { type: 'string', enum: ['public', 'unlisted', 'classroom'] }, classroomId: { type: 'string', format: 'uuid', nullable: true }, classroomIds: { type: 'array', items: { type: 'string', format: 'uuid' } }, judgeMode: { type: 'string', enum: ['stdin', 'function'] }, starterCode: { type: 'string' }, referenceCode: { type: 'string' }, teacherSolution: { type: 'object', nullable: true }, tests: { type: 'array', items: { type: 'object', properties: { visibility: { type: 'string', enum: ['sample', 'hidden'] }, input: { type: 'string' }, expected: { type: 'string' }, weight: { type: 'integer' } } } } } },
      AlgorithmInput: { type: 'object', required: ['title', 'fileName', 'htmlContent'], properties: { title: { type: 'string', maxLength: 160 }, topic: { type: 'string', maxLength: 80 }, description: { type: 'string', maxLength: 1000 }, fileName: { type: 'string', maxLength: 160 }, htmlContent: { type: 'string' } } },
    },
  },
  paths: {
    '/health': { get: { summary: 'Liveness', responses: { '200': { description: 'Process is running' } } } },
    '/ready': { get: { summary: 'Database readiness', responses: { '200': { description: 'Ready' }, '503': { description: 'Database unavailable' } } } },
    '/auth/me': { get: { summary: 'Current user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'User profile' }, '401': { description: 'Unauthorized' } } } },
    '/users': {
      get: { summary: 'List users (admin)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Users' }, '403': { description: 'Forbidden' } } },
      post: { summary: 'Create internal user account (admin)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string', minLength: 6 }, role: { type: 'string', enum: ['member', 'admin'] }, teacher: { type: 'boolean' } } } } } }, responses: { '201': { description: 'Created user' }, '403': { description: 'Forbidden' }, '409': { description: 'Username already exists' } } },
    },
    '/users/me/password': {
      put: { summary: 'Change current user password', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['currentPassword', 'newPassword'], properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 6 } } } } } }, responses: { '200': { description: 'Password changed' }, '400': { description: 'Current password incorrect or invalid input' } } },
    },
    '/users/{id}': {
      patch: { summary: 'Update user account or reset password (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: { username: { type: 'string' }, role: { type: 'string', enum: ['member', 'admin'] }, teacher: { type: 'boolean' }, password: { type: 'string', minLength: 6 } } } } } }, responses: { '200': { description: 'Updated user' }, '403': { description: 'Forbidden' }, '404': { description: 'User not found' }, '409': { description: 'Username already exists' } } },
      delete: { summary: 'Delete internal user account (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted' }, '403': { description: 'Forbidden' }, '404': { description: 'User not found' }, '409': { description: 'User has owned resources or audit history' } } },
    },
    '/users/{id}/teacher-role': { put: { summary: 'Grant or revoke teacher role (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } } } } } }, responses: { '200': { description: 'Role updated' }, '403': { description: 'Forbidden' }, '404': { description: 'User not found' } } } },
    '/classrooms': {
      get: { summary: 'List owned and joined classrooms', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Classrooms' } } },
      post: { summary: 'Create classroom (teacher)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ClassroomInput' } } } }, responses: { '201': { description: 'Classroom and one-time join code' }, '403': { description: 'Forbidden' } } },
    },
    '/classrooms/join': { post: { summary: 'Join classroom by code', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['joinCode'], properties: { joinCode: { type: 'string' } } } } } }, responses: { '200': { description: 'Joined or pending approval' }, '404': { description: 'Invalid code' } } } },
    '/classrooms/{id}': {
      get: { summary: 'Get accessible classroom', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Classroom' }, '404': { description: 'Not found or inaccessible' } } },
      patch: { summary: 'Update or archive owned classroom', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Updated classroom' }, '404': { description: 'Not found or inaccessible' } } },
    },
    '/classrooms/{id}/rotate-code': { post: { summary: 'Rotate join code (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'One-time join code' }, '404': { description: 'Not found or inaccessible' } } } },
    '/classrooms/{id}/members': { get: { summary: 'List members (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Members' }, '404': { description: 'Not found or inaccessible' } } } },
    '/classrooms/{id}/members/{memberId}': { patch: { summary: 'Approve, reject, or remove member (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'memberId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['active', 'rejected', 'removed'] }, reason: { type: 'string', maxLength: 500 } } } } } }, responses: { '200': { description: 'Member updated' }, '400': { description: 'Invalid transition or reason' }, '404': { description: 'Not found or inaccessible' } } } },
    '/classrooms/{id}/topics': {
      get: { summary: 'List classroom topics and problem counts', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Topic overview' } } },
      post: { summary: 'Create classroom topic (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '201': { description: 'Created topic' }, '409': { description: 'Duplicate topic name' } } },
    },
    '/classrooms/{id}/topics/{topicId}': {
      patch: { summary: 'Rename classroom topic (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'topicId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Renamed topic' } } },
      delete: { summary: 'Delete classroom topic (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'topicId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted topic' } } },
    },
    '/classrooms/{id}/problems/topic': {
      put: { summary: 'Assign or move problem into classroom topic (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Assigned' } } },
    },
    '/classrooms/{id}/topic-filter': {
      get: { summary: 'Get persisted classroom topic filter for current user', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Saved filter state' } } },
      put: { summary: 'Save classroom topic filter for current user', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Saved filter state' } } },
    },
    '/classrooms/{id}/problems/{problemId}/drafts/{userId}': {
      get: { summary: 'Get a student problem draft (owner of the draft, or classroom teacher for active students)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'problemId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Draft or null' }, '404': { description: 'Not found' } } },
      put: { summary: 'Autosave a student problem draft', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'problemId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Saved draft' }, '400': { description: 'Validation error' }, '404': { description: 'Not found' } } },
    },
    '/classrooms/{id}/problem-drafts': {
      get: { summary: 'List active students drafts for up to 50 problems (teacher)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }, { name: 'problemIds', in: 'query', required: true, description: 'Comma-separated problem UUIDs, 1-50', schema: { type: 'string' } }], responses: { '200': { description: 'Drafts without CRDT state' }, '400': { description: 'Validation error' } } },
    },
    '/classrooms/{id}/live-session': {
      get: { summary: 'Get collaborative live coding session state', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Live session state' } } },
    },
    '/classrooms/{id}/live-session/start': {
      post: { summary: 'Start or update live coding session (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Started live session' } } },
    },
    '/classrooms/{id}/live-session/end': {
      post: { summary: 'End live coding session (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Ended live session' } } },
    },
    '/classrooms/{id}/live-session/permissions': {
      put: { summary: 'Grant or revoke student edit permissions in live session (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Updated permissions' } } },
    },
    '/classrooms/{id}/live-session/state': {
      patch: { summary: 'Save live coding CRDT snapshot (owner or permitted editor)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Saved state' } } },
    },
    '/classrooms/{id}/live-session/run': {
      post: { summary: 'Run Python code in live coding room (owner or permitted editor)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Run result' } } },
    },
    '/problems': {
      get: { summary: 'List accessible problems', security: [{ bearerAuth: [] }], parameters: [{ name: 'search', in: 'query', schema: { type: 'string' } }, { name: 'topic', in: 'query', schema: { type: 'string' } }, { name: 'difficulty', in: 'query', schema: { type: 'string', enum: ['easy', 'medium', 'hard'] } }, { name: 'mine', in: 'query', schema: { type: 'string', enum: ['true', 'false'] } }, { name: 'page', in: 'query', schema: { type: 'integer' } }], responses: { '200': { description: 'Paginated problems' } } },
      post: { summary: 'Create problem draft (teacher)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ProblemDraft' } } } }, responses: { '201': { description: 'Created draft' }, '403': { description: 'Forbidden' } } },
    },
    '/problems/{id}': {
      get: { summary: 'Get accessible published revision or owned draft by ID or slug', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Problem detail; hidden tests only for owner' }, '404': { description: 'Not found or inaccessible' } } },
      put: { summary: 'Save new problem revision with optimistic version check', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['expectedVersion', 'draft'], properties: { expectedVersion: { type: 'integer' }, draft: { $ref: '#/components/schemas/ProblemDraft' } } } } } }, responses: { '200': { description: 'Saved' }, '409': { description: 'Version conflict' } } },
    },
    '/problems/{id}/solution-file': { get: { summary: 'Download or preview teacher solution document (owner/admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Teacher solution document bytes' }, '403': { description: 'Forbidden' }, '404': { description: 'Not found' } } } },
    '/problems/{id}/publish': { post: { summary: 'Publish current revision (owner)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Published' }, '400': { description: 'Required content or tests missing' }, '409': { description: 'Version conflict' } } } },
    '/problems/{id}/archive': { post: { summary: 'Archive owned problem', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Archived' } } } },
    '/algorithms': {
      get: { summary: 'List and search algorithm visualizations', security: [{ bearerAuth: [] }], parameters: [{ name: 'search', in: 'query', schema: { type: 'string' } }, { name: 'topic', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Algorithm summaries' } } },
      post: { summary: 'Create algorithm visualization (admin)', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AlgorithmInput' } } } }, responses: { '201': { description: 'Created' }, '403': { description: 'Forbidden' } } },
    },
    '/algorithms/{id}': {
      get: { summary: 'Get algorithm visualization HTML detail', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Algorithm detail' }, '404': { description: 'Not found' } } },
      put: { summary: 'Update algorithm visualization (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/AlgorithmInput' } } } }, responses: { '200': { description: 'Updated' }, '403': { description: 'Forbidden' }, '404': { description: 'Not found' } } },
      delete: { summary: 'Delete algorithm visualization (admin)', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted' }, '403': { description: 'Forbidden' }, '404': { description: 'Not found' } } },
    },
    '/demo-items': {
      get: { summary: 'List demo items', security: [{ bearerAuth: [] }], parameters: [{ name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'pageSize', in: 'query', schema: { type: 'integer' } }, { name: 'search', in: 'query', schema: { type: 'string' } }], responses: { '200': { description: 'Paginated items' } } },
      post: { summary: 'Create demo item', security: [{ bearerAuth: [] }], requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/DemoItemInput' } } } }, responses: { '201': { description: 'Created' }, '400': { description: 'Invalid request' } } },
    },
    '/demo-items/{id}': {
      get: { summary: 'Get demo item', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Item' }, '404': { description: 'Not found' } } },
      patch: { summary: 'Update demo item', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'Updated' } } },
      delete: { summary: 'Delete demo item', security: [{ bearerAuth: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }], responses: { '204': { description: 'Deleted' } } },
    },
  },
} as const;
