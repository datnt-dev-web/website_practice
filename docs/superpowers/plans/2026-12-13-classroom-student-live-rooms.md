# Phòng code realtime riêng cho từng học sinh — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gia sư 1 kèm 1: giáo viên và học sinh cùng code trên **một** bản theo thời gian thực (giống Google Docs) trong phòng của học sinh, giáo viên luôn thấy code em đang gõ, và bản nháp được tự lưu lên server.

**Architecture:** Thay phòng chung `classroom-problem-live:{lớp}:{bài}` (chỉ GV phát) bằng phòng của học sinh `…:{lớp}:{bài}:student:{userId}` mà **cả học sinh lẫn giáo viên đều ghi**. Học sinh luôn vào phòng của mình; giáo viên vào phòng của học sinh trong lớp (1 kèm 1 nên mặc định em đầu tiên; lớp nhiều em thì có ô chọn). Bản nháp (code + trạng thái Yjs base64) lưu vào bảng `classroom_problem_drafts` qua API module `classrooms`. **Không** có phòng trình chiếu, ngăn theo dõi nhiều em hay polling.

**Tech Stack:** Express 5, Sequelize 6, PostgreSQL, Zod (`packages/shared`), Next.js App Router, Ant Design, TanStack Query, Yjs, Supabase Realtime Broadcast + Presence.

**Spec:** Lựa chọn của người dùng ngày 2026-12-13 (trong hội thoại): (1) mỗi HS phòng riêng + GV trình chiếu; (2) GV xem **và sửa** cùng em; (3) tự lưu bản nháp lên server; (4) **chưa** khóa kênh private; (5) sau đó người dùng nói "đây là web gia sư 1 vs 1 nên k cần phức tạp" → bỏ phòng trình chiếu và giao diện theo dõi nhiều em.

## Global Constraints

- Không thêm thư viện mới; dùng `yjs`, Supabase Realtime, helper sẵn có trong `apps/web/src/features/classrooms/yjs-monaco-binding.ts`.
- Kênh realtime vẫn công khai (quyết định của người dùng); kiểm tra người gửi ở client như hiện nay. Quyền đọc/ghi bản nháp **qua API** phải kiểm ở backend.
- Contract dùng chung (Zod + type) đặt ở `packages/shared/src/schemas/classroom.ts`; web không import gì từ `apps/api`.
- Giới hạn: `PROBLEM_DRAFT_MAX_CODE_LENGTH = 100_000` ký tự, `PROBLEM_DRAFT_MAX_STATE_LENGTH = 400_000` ký tự (base64), định nghĩa một lần trong shared.
- Tự lưu: debounce `DRAFT_AUTOSAVE_DELAY_MS = 1500`, hằng số đặt trong `apps/web/src/features/problems/live-room.ts`.
- Migration mới, có `down`; UUID FK `ON DELETE CASCADE`, khóa chính ghép, index, timestamps, `ENABLE ROW LEVEL SECURITY` như các migration khác.
- Chú thích và tài liệu mới viết tiếng Việt. Trang làm bài ngoài lớp (không có `classroomId`) giữ nguyên hành vi localStorage.
- Bỏ tính năng "bật quyền cùng sửa" (co-editor switch): trong phòng của học sinh, cả hai luôn cùng sửa.
- Không làm phòng trình chiếu, ngăn theo dõi nhiều em, polling bản nháp (1 kèm 1).

## Review Focus

1. Học sinh đã có bài làm dở trong localStorage (`problem-draft:{slug}`) từ phiên bản cũ, chưa có bản nháp server → lần đầu mở phải nạp lại bài đó, không mất bài. (Task 4)
2. Giáo viên sửa code của một em đang **offline** → được lưu; em mở lại thấy bản đã sửa. (Task 2, Task 4)
3. Học sinh mở cùng bài ở hai tab/máy, hoặc GV và HS cùng gõ một lúc → hội tụ cùng nội dung, không nhân đôi code. (Task 3; Task 5 kiểm tay)
4. Học sinh bị loại khỏi lớp hoặc học sinh khác cố đọc/ghi bản nháp của bạn → 404. (Task 2)
5. Code vượt giới hạn → API trả 400, editor vẫn gõ được và hiện cảnh báo "Không lưu được bản nháp" thay vì treo. (Task 2, Task 4)

---

### Task 1: Bảng và repository bản nháp

**Files:**
- Create: `apps/api/src/database/migrations/202612130001-classroom-problem-drafts.ts`
- Create: `apps/api/src/database/models/classroom-problem-draft.model.ts`
- Modify: `apps/api/src/database/models/index.ts` (đăng ký model như các model khác)
- Modify: `packages/shared/src/schemas/classroom.ts`
- Modify: `apps/api/src/modules/classrooms/domain/classroom-repository.ts`
- Modify: `apps/api/src/modules/classrooms/infrastructure/sequelize-classroom-repository.ts`
- Test: `apps/api/tests/database.integration.test.ts`

**Interfaces:**
- Produces (shared):
  - `PROBLEM_DRAFT_MAX_CODE_LENGTH`, `PROBLEM_DRAFT_MAX_STATE_LENGTH`
  - `classroomProblemDraftSaveSchema = z.object({ code: z.string().max(PROBLEM_DRAFT_MAX_CODE_LENGTH), yjsState: z.string().max(PROBLEM_DRAFT_MAX_STATE_LENGTH).nullable() })`, type `ClassroomProblemDraftSave`
  - `type ClassroomProblemDraft = { classroomId: string; problemId: string; userId: string; email: string; code: string; yjsState: string | null; updatedAt: string }`
- Produces (repository port):
  - `findProblemDraft(classroomId: string, problemId: string, userId: string): Promise<ClassroomProblemDraft | null>`
  - `upsertProblemDraft(classroomId: string, problemId: string, userId: string, input: ClassroomProblemDraftSave): Promise<ClassroomProblemDraft>`
  - `listProblemDrafts(classroomId: string, problemIds: string[]): Promise<ClassroomProblemDraft[]>` — chỉ thành viên `active`, không trả `yjsState` (đặt `null`) để payload nhẹ.

Bảng `classroom_problem_drafts`: `classroom_id` (FK classrooms), `problem_id` (FK problems), `user_id` (FK profiles), PK `(classroom_id, problem_id, user_id)`, `code TEXT NOT NULL DEFAULT ''`, `yjs_state TEXT NULL`, `created_at`, `updated_at`; index `(classroom_id, problem_id, updated_at)`.

- [ ] **Step 1: Viết integration test thất bại** `it('upserts and lists classroom problem drafts')`: tạo lớp + bài + học sinh active; `upsertProblemDraft(…, { code: 'print(1)', yjsState: 'AAE=' })` rồi gọi lại với `code: 'print(2)'` → `findProblemDraft` trả `code === 'print(2)'`, `yjsState === 'AAE='`; `listProblemDrafts(classroomId, [problemId])` trả 1 phần tử có `email` của học sinh và `yjsState === null`; một thành viên `removed` có bản nháp không xuất hiện trong list.
- [ ] **Step 2: Chạy** `npm run test:integration` (với `TEST_DATABASE_URL` local) → FAIL vì chưa có bảng/hàm.
- [ ] **Step 3: Viết migration, model, schema shared và 3 hàm repository** (upsert dùng `Model.upsert` với PK ghép).
- [ ] **Step 4: Chạy** `npm run build -w @starter/shared && npm run test:integration` → PASS; `npm run typecheck` → PASS (cập nhật mock repository trong `apps/api/tests/classroom-service.test.ts` thêm 3 hàm `vi.fn`).
- [ ] **Step 5: Commit** `feat(classrooms): add classroom problem drafts table and repository`

### Task 2: API bản nháp có kiểm quyền

**Files:**
- Modify: `apps/api/src/modules/classrooms/application/classroom-service.ts`
- Modify: `apps/api/src/modules/classrooms/presentation/routes.ts`
- Modify: `apps/api/src/routes/openapi.ts`
- Test: `apps/api/tests/classroom-service.test.ts`

**Interfaces:**
- Consumes: Task 1 repository + schema.
- Produces (HTTP, envelope `{ success, data }`):
  - `GET /classrooms/:id/problems/:problemId/drafts/:userId` → `ClassroomProblemDraft | null`
  - `PUT /classrooms/:id/problems/:problemId/drafts/:userId` body `ClassroomProblemDraftSave` → `ClassroomProblemDraft`
  - `GET /classrooms/:id/problem-drafts?problemIds=<uuid,uuid,…>` (teacher/admin, tối đa 50 id) → `ClassroomProblemDraft[]`
- Produces (service): `problemDraft(user, id, problemId, userId)`, `saveProblemDraft(user, id, problemId, userId, input)`, `listProblemDrafts(user, id, problemIds)`.

Quy tắc quyền (đều trả 404 `Classroom not found`/`Problem not found` như phần còn lại của service): người gọi phải `activeAccess`; bài phải thuộc lớp (`problemsBelongToClassroom(id, [problemId])`); nếu `userId !== user.id` thì người gọi phải `canManage` **và** `userId` phải là thành viên `active`; list chỉ cho `managed`.

- [ ] **Step 1: Viết test thất bại** trong `describe('classroom problem drafts')`:
  - `student saves own draft` → `upsertProblemDraft` được gọi với `student.id`.
  - `student cannot read or save another user's draft` → reject `AppError` status 404.
  - `teacher saves an active student's draft` → OK; `teacher cannot save draft of a non-member` → 404.
  - `rejects problems outside the classroom` (`problemsBelongToClassroom` → false) → 404.
  - `outsider cannot list drafts` → 404.
  - API (supertest qua `createApp`): `PUT` với `code` dài `PROBLEM_DRAFT_MAX_CODE_LENGTH + 1` → 400; `GET /problem-drafts?problemIds=` không phải uuid → 400.
- [ ] **Step 2: Chạy** `npx vitest run apps/api/tests/classroom-service.test.ts` → FAIL.
- [ ] **Step 3: Cài đặt 3 method service, 3 route (Zod validate params/query/body) và mục OpenAPI.**
- [ ] **Step 4: Chạy** lại test → PASS; `npm run lint && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(classrooms): add problem draft API with ownership checks`

### Task 3: Hook phòng live của học sinh

**Files:**
- Create: `apps/web/src/features/problems/live-room.ts`
- Create: `apps/web/src/features/problems/live-room.test.ts`
- Modify: `apps/web/src/features/problems/use-problem-live-doc.ts`
- Modify: `apps/web/src/features/problems/problem-workspace.tsx` (chỉ gỡ UI co-editor và truyền `studentId`)

**Interfaces:**
- Produces (`live-room.ts`):
  - `liveRoomChannel(classroomId: string, problemId: string, studentId: string): string` → `classroom-problem-live:{c}:{p}:student:{studentId}`
  - `canWriteLiveRoom(studentId: string, senderId: string, teacherIds: ReadonlySet<string>): boolean` → `senderId === studentId || teacherIds.has(senderId)`
  - Hằng số `DRAFT_AUTOSAVE_DELAY_MS = 1500`.
- Produces (hook): `useProblemLiveDoc({ classroomId, problemId, slug, starterCode, problemOwnerId, studentId, enabled })` — `studentId: string | undefined` (undefined → không kết nối); trả về như cũ **bỏ** `coEditorIds`/`toggleCoEditor`, **thêm** `canEdit: boolean`, `saveError: string | null` (Task 4 điền; Task 3 luôn `null`).

- [ ] **Step 1: Viết test thất bại** cho `live-room.ts`: tên kênh đúng dạng trên; `canWriteLiveRoom` — chính học sinh: true; học sinh khác: false; giáo viên (trong teacherIds): true.
- [ ] **Step 2: Chạy** `npx vitest run apps/web/src/features/problems/live-room.test.ts` → FAIL.
- [ ] **Step 3: Viết `live-room.ts`; sửa hook:** kênh theo `liveRoomChannel`; mọi người `canWriteLiveRoom` (học sinh chủ phòng + giáo viên) đều broadcast `yjs-update` và trả lời `yjs-sync-req`; chỉ nhận update từ người `canWriteLiveRoom`; bỏ toàn bộ logic co-editor và sự kiện `co-editors`; giữ `tabId`. Phòng học sinh không đọc/ghi localStorage (Task 4 thay bằng server); tạm seed `applyDeterministicSeed(starterCode)` rồi `requestSync`. Trong `ProblemWorkspacePanel`: học sinh truyền `studentId` = id của mình; giáo viên tạm truyền `undefined` (Task 5 chọn học sinh). Gỡ Switch co-editor.
- [ ] **Step 4: Chạy** test → PASS; `cd apps/web && npx tsc --noEmit`, `npm run lint`, `npm run test` → PASS.
- [ ] **Step 5: Commit** `refactor(problems): move live IDE to per-student collaborative rooms`

### Task 4: Nạp và tự lưu bản nháp trong phòng học sinh

**Files:**
- Create: `apps/web/src/features/problems/use-problem-draft-sync.ts`
- Modify: `apps/web/src/features/problems/use-problem-live-doc.ts`

**Interfaces:**
- Consumes: API Task 2, `studentId` + `DRAFT_AUTOSAVE_DELAY_MS` từ Task 3.
- Produces: `useProblemDraftSync({ classroomId, problemId, studentId, enabled })` → `{ initialDraft: ClassroomProblemDraft | null | undefined /* undefined = đang tải */, scheduleSave(code: string, yjsState: string): void, saveError: string | null }`.

Thứ tự khởi tạo Y.Doc phòng học sinh: chờ `initialDraft !== undefined` → nếu có `yjsState` thì `Y.applyUpdate`; nếu không có bản nháp nhưng `localStorage['problem-draft:{slug}']` có và người mở là chính học sinh → `replaceYText` với nội dung đó (di trú bài cũ) rồi xóa key; còn lại `applyDeterministicSeed(starterCode)`. Sau đó mới `requestSync` để hợp nhất với người đang online. Mọi cập nhật cục bộ (`YJS_LOCAL_ORIGIN`) của người `canEdit` (học sinh hoặc giáo viên) gọi `scheduleSave(text, base64(encodeStateAsUpdate))`. Lỗi lưu (4xx/5xx) → `saveError` = `'Không lưu được bản nháp, hãy sao chép code để tránh mất bài.'`, không ném lỗi.

- [ ] **Step 1: Viết test thất bại** `apps/web/src/features/problems/use-problem-draft-sync.test.tsx` (mock `apiRequest`, fake timers): gọi `scheduleSave` 3 lần trong 1000ms → sau `DRAFT_AUTOSAVE_DELAY_MS` chỉ 1 lần `PUT …/drafts/{studentId}` với code cuối; `apiRequest` reject → `saveError` có chuỗi trên; `enabled: false` → không gọi API.
- [ ] **Step 2: Chạy** test → FAIL.
- [ ] **Step 3: Cài đặt hook và nối vào `useProblemLiveDoc` theo thứ tự khởi tạo trên.**
- [ ] **Step 4: Chạy** `npx vitest run apps/web` → PASS.
- [ ] **Step 5: Commit** `feat(problems): autosave student live drafts to the server`

### Task 5: Giáo viên vào phòng của học sinh

**Files:**
- Create: `apps/web/src/features/classrooms/use-classroom-students.ts`
- Create: `apps/web/src/features/classrooms/use-classroom-students.test.tsx`
- Modify: `apps/web/src/features/problems/problem-workspace.tsx`
- Modify: `apps/web/src/features/classrooms/classroom-problem-overview.tsx`

**Interfaces:**
- Consumes: hook Task 3/4; API có sẵn `GET /classrooms/:id/members` (chỉ chủ lớp; trả `{ userId, email, status }[]`).
- Produces: `useClassroomStudents(classroomId: string, enabled: boolean)` → `{ students: { userId: string; email: string }[]; isLoading: boolean }` (chỉ `status === 'active'`, giữ thứ tự API). `ProblemWorkspacePanel` thêm prop `studentId?: string` (giáo viên truyền vào).

Hành vi:
- Học sinh: editor = phòng của mình (như Task 3).
- Giáo viên ở trang làm bài (`ProblemWorkspace`) và trang tổng hợp: chọn học sinh bằng `Select` "Học sinh" (mặc định em đầu tiên; lớp chỉ 1 em thì không hiện Select, chỉ hiện tên em). Trang tổng hợp dùng **một** lựa chọn cho cả trang, truyền `studentId` vào mọi panel. Lớp chưa có học sinh → `Empty` "Lớp chưa có học sinh" thay editor.
- Giáo viên đang ở phòng của học sinh: ẩn nút "Nộp bài" (nộp sẽ ghi bài dưới tên GV), vẫn cho Chạy thử/Gợi ý.
- Nhãn editor: "Code của {tên em} · Realtime". Hiện `saveError` bằng `Alert type="warning"` trên editor.
- Trang tổng hợp giữ khu "Bài làm học sinh" (bài nộp gần nhất) như hiện nay.

- [ ] **Step 1: Viết test thất bại** `use-classroom-students.test.tsx` (mock `apiRequest`): API trả 3 thành viên `active`, `pending`, `removed` → `students` chỉ có em `active`; `enabled: false` → không gọi API.
- [ ] **Step 2: Chạy** test → FAIL.
- [ ] **Step 3: Cài đặt hook, Select học sinh, prop `studentId`, ẩn Nộp bài, nhãn và Alert như mô tả.**
- [ ] **Step 4: Chạy** `npm run lint && npm run typecheck && npm run test && npm run build` → PASS.
- [ ] **Step 5: Kiểm tay** trên local (2 trình duyệt GV + HS): HS gõ → GV thấy ngay; GV gõ → HS thấy ngay, không nhân đôi; HS tắt tab, GV sửa, HS mở lại → thấy bản sửa; HS mở 2 tab → cùng nội dung.
- [ ] **Step 6: Commit** `feat(classrooms): teacher joins the student's live room`

### Task 6: Chạy migration và triển khai

- [ ] **Step 1:** Xem lại `DATABASE_URL` đích rồi chạy `npm run db:migrate` trên local; xác nhận bảng `classroom_problem_drafts` tồn tại.
- [ ] **Step 2:** Hỏi người dùng trước khi migrate production (AGENTS.md: không tự chạy migration trên môi trường đích) và trước khi push/merge.
