# Phòng code realtime riêng cho từng học sinh — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mỗi học sinh code trong phòng Yjs riêng (không bị trộn code), giáo viên xem và sửa cùng từng em theo thời gian thực, giáo viên có phòng "trình chiếu" riêng cho cả lớp, và bản nháp của học sinh được tự lưu lên server.

**Architecture:** Thay phòng chung `classroom-problem-live:{lớp}:{bài}` bằng hai loại phòng: phòng học sinh `…:{lớp}:{bài}:student:{userId}` (học sinh + giáo viên được ghi) và phòng trình chiếu `…:{lớp}:{bài}:present` (chỉ giáo viên ghi, học sinh chỉ xem). Bản nháp (code + trạng thái Yjs base64) lưu vào bảng mới `classroom_problem_drafts`, qua API trong module `classrooms`. Trang tổng hợp đọc bản nháp của mọi em theo chu kỳ, bấm vào một em để vào phòng live của em đó.

**Tech Stack:** Express 5, Sequelize 6, PostgreSQL, Zod (`packages/shared`), Next.js App Router, Ant Design, TanStack Query, Yjs, Supabase Realtime Broadcast + Presence.

**Spec:** Lựa chọn của người dùng ngày 2026-12-13 (trong hội thoại): (1) mỗi HS phòng riêng + GV trình chiếu; (2) GV xem **và sửa** cùng em; (3) tự lưu bản nháp lên server; (4) **chưa** khóa kênh private.

## Global Constraints

- Không thêm thư viện mới; dùng `yjs`, Supabase Realtime, helper sẵn có trong `apps/web/src/features/classrooms/yjs-monaco-binding.ts`.
- Kênh realtime vẫn công khai (quyết định của người dùng); kiểm tra người gửi ở client như hiện nay. Quyền đọc/ghi bản nháp **qua API** phải kiểm ở backend.
- Contract dùng chung (Zod + type) đặt ở `packages/shared/src/schemas/classroom.ts`; web không import gì từ `apps/api`.
- Giới hạn: `PROBLEM_DRAFT_MAX_CODE_LENGTH = 100_000` ký tự, `PROBLEM_DRAFT_MAX_STATE_LENGTH = 400_000` ký tự (base64), định nghĩa một lần trong shared.
- Tự lưu: debounce `DRAFT_AUTOSAVE_DELAY_MS = 1500`; trang tổng hợp làm mới bản nháp mỗi `DRAFT_OVERVIEW_REFRESH_MS = 5000`; "đang làm" nếu `updatedAt` trong `DRAFT_ACTIVE_WINDOW_MS = 30000`. Hằng số web đặt trong `apps/web/src/features/problems/live-room.ts`.
- Migration mới, có `down`; UUID FK `ON DELETE CASCADE`, khóa chính ghép, index, timestamps, `ENABLE ROW LEVEL SECURITY` như các migration khác.
- Chú thích và tài liệu mới viết tiếng Việt. Trang làm bài ngoài lớp (không có `classroomId`) giữ nguyên hành vi localStorage.
- Bỏ tính năng "bật quyền cùng sửa" (co-editor switch) vì giáo viên giờ sửa trực tiếp trong phòng của em.

## Review Focus

1. Học sinh đã có bài làm dở trong localStorage (`problem-draft:{slug}`) từ phiên bản cũ, chưa có bản nháp server → lần đầu mở phải nạp lại bài đó, không mất bài. (Task 4)
2. Giáo viên sửa code của một em đang **offline** → được lưu; em mở lại thấy bản đã sửa. (Task 2, Task 4)
3. Học sinh mở cùng bài ở hai tab/máy → hai tab hội tụ cùng nội dung, không nhân đôi code. (Task 3)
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

### Task 3: Hook phòng live theo loại phòng

**Files:**
- Create: `apps/web/src/features/problems/live-room.ts`
- Create: `apps/web/src/features/problems/live-room.test.ts`
- Modify: `apps/web/src/features/problems/use-problem-live-doc.ts`

**Interfaces:**
- Produces (`live-room.ts`):
  - `type LiveRoom = { kind: 'student'; studentId: string } | { kind: 'presentation' }`
  - `liveRoomChannel(classroomId: string, problemId: string, room: LiveRoom): string` → `classroom-problem-live:{c}:{p}:student:{id}` hoặc `classroom-problem-live:{c}:{p}:present`
  - `canWriteLiveRoom(room: LiveRoom, userId: string, teacherIds: ReadonlySet<string>): boolean` — student room: `userId === studentId || teacherIds.has(userId)`; presentation: `teacherIds.has(userId)`
  - Hằng số `DRAFT_AUTOSAVE_DELAY_MS`, `DRAFT_OVERVIEW_REFRESH_MS`, `DRAFT_ACTIVE_WINDOW_MS` (giá trị ở Global Constraints).
- Produces (hook): `useProblemLiveDoc({ classroomId, problemId, slug, starterCode, problemOwnerId, room, enabled })` trả về như cũ **bỏ** `coEditorIds`/`toggleCoEditor`, **thêm** `canEdit: boolean`, `teacherOnline: boolean` (có peer `isTeacher` khác mình), `saveError: string | null`.

- [ ] **Step 1: Viết test thất bại** cho `live-room.ts`: tên kênh đúng hai dạng trên; `canWriteLiveRoom` — học sinh A ghi phòng A: true; học sinh B ghi phòng A: false; giáo viên ghi phòng A: true; học sinh ghi phòng trình chiếu: false; giáo viên ghi phòng trình chiếu: true.
- [ ] **Step 2: Chạy** `npx vitest run apps/web/src/features/problems/live-room.test.ts` → FAIL.
- [ ] **Step 3: Viết `live-room.ts`; sửa hook dùng `liveRoomChannel` và `canWriteLiveRoom` thay `isAllowedSender`/co-editor.** Người được ghi mới broadcast và trả lời `yjs-sync-req`; giữ cơ chế `tabId` để hai tab cùng người hội tụ. Phòng trình chiếu giữ lưu `localStorage` như logic giáo viên hiện nay; phòng học sinh bỏ localStorage (Task 4 thay bằng server).
- [ ] **Step 4: Chạy** test → PASS; `cd apps/web && npx tsc --noEmit` sẽ báo lỗi ở nơi dùng `coEditorIds` → để Task 5 sửa, hoặc tạm thời gỡ phần switch trong `problem-workspace.tsx` để typecheck PASS.
- [ ] **Step 5: Commit** `refactor(problems): split live IDE into per-student and presentation rooms`

### Task 4: Nạp và tự lưu bản nháp trong phòng học sinh

**Files:**
- Create: `apps/web/src/features/problems/use-problem-draft-sync.ts`
- Modify: `apps/web/src/features/problems/use-problem-live-doc.ts`

**Interfaces:**
- Consumes: API Task 2, `LiveRoom` + hằng số Task 3.
- Produces: `useProblemDraftSync({ classroomId, problemId, studentId, enabled })` → `{ initialDraft: ClassroomProblemDraft | null | undefined /* undefined = đang tải */, scheduleSave(code: string, yjsState: string): void, saveError: string | null }`.

Thứ tự khởi tạo Y.Doc phòng học sinh: chờ `initialDraft !== undefined` → nếu có `yjsState` thì `Y.applyUpdate`; nếu không có bản nháp nhưng `localStorage['problem-draft:{slug}']` có và người mở là chính học sinh → `replaceYText` với nội dung đó (di trú bài cũ) rồi xóa key; còn lại `applyDeterministicSeed(starterCode)`. Sau đó mới `requestSync` để hợp nhất với người đang online. Mọi cập nhật cục bộ (`YJS_LOCAL_ORIGIN`) của người `canEdit` gọi `scheduleSave(text, base64(encodeStateAsUpdate))`. Lỗi lưu (4xx/5xx) → `saveError` = `'Không lưu được bản nháp, hãy sao chép code để tránh mất bài.'`, không ném lỗi.

- [ ] **Step 1: Viết test thất bại** `apps/web/src/features/problems/use-problem-draft-sync.test.tsx` (mock `apiRequest`, fake timers): gọi `scheduleSave` 3 lần trong 1000ms → sau `DRAFT_AUTOSAVE_DELAY_MS` chỉ 1 lần `PUT …/drafts/{studentId}` với code cuối; `apiRequest` reject → `saveError` có chuỗi trên; `enabled: false` → không gọi API.
- [ ] **Step 2: Chạy** test → FAIL.
- [ ] **Step 3: Cài đặt hook và nối vào `useProblemLiveDoc` theo thứ tự khởi tạo trên.**
- [ ] **Step 4: Chạy** `npx vitest run apps/web` → PASS.
- [ ] **Step 5: Commit** `feat(problems): autosave student live drafts to the server`

### Task 5: Giao diện làm bài, trình chiếu và theo dõi học sinh

**Files:**
- Create: `apps/web/src/features/problems/live-code-editor.tsx` (khung tag người online + Monaco gắn Yjs, nhận kết quả hook)
- Modify: `apps/web/src/features/problems/problem-workspace.tsx`
- Modify: `apps/web/src/features/classrooms/classroom-problem-overview.tsx`

**Interfaces:**
- Consumes: hook Task 3/4, API list Task 2.
- Produces: `LiveCodeEditor({ liveDoc, height, readOnly?: boolean, label: string })`; `ProblemWorkspacePanel` thêm prop tùy chọn `studentId?: string` (giáo viên mở phòng của em này; mặc định: học sinh → phòng mình, giáo viên → phòng trình chiếu).

Hành vi:
- Học sinh: editor chính = phòng của mình (Chạy thử/Nộp dùng code này). Khi `teacherOnline` ở phòng trình chiếu, hiện thêm khung chỉ đọc "Giáo viên đang trình chiếu" phía dưới.
- Giáo viên ở trang làm bài/tổng hợp: editor chính ghi nhãn "Trình chiếu cho cả lớp".
- Trang tổng hợp: thay modal xem code bằng Drawer cho từng em với 2 tab "Đang làm (live)" (`ProblemWorkspacePanel` với `studentId`, sửa được) và "Bài nộp gần nhất" (code chỉ đọc như modal cũ). Nút mỗi em hiện "● đang làm" nếu `updatedAt` trong `DRAFT_ACTIVE_WINDOW_MS`, kèm kết quả nộp như hiện nay. Danh sách bản nháp lấy bằng **một** lời gọi `/problem-drafts?problemIds=` cho các bài của trang, `refetchInterval: DRAFT_OVERVIEW_REFRESH_MS`.
- Hiện `saveError` bằng `Alert type="warning"` trên editor.

- [ ] **Step 1: Viết test thất bại** `apps/web/src/features/problems/live-code-editor.test.tsx`: render với `liveDoc` giả `{ connected: true, onlinePeers: [{ username: 'khang', isTeacher: false, … }], saveError: 'Không lưu được…' }` → thấy "● Realtime", "khang", Alert cảnh báo; `readOnly` → Monaco nhận `options.readOnly === true` (mock `CodeEditor`).
- [ ] **Step 2: Chạy** test → FAIL.
- [ ] **Step 3: Cài đặt `LiveCodeEditor`, sửa panel và trang tổng hợp như mô tả.**
- [ ] **Step 4: Chạy** `npm run lint && npm run typecheck && npm run test && npm run build` → PASS.
- [ ] **Step 5: Kiểm tay** trên local (2 trình duyệt: GV + HS): HS gõ → GV thấy trong Drawer trong ~1s; GV sửa trong Drawer → HS thấy ngay; HS tắt tab, GV sửa, HS mở lại → thấy bản sửa; GV gõ ở editor chính → HS thấy khung "Giáo viên đang trình chiếu"; hai HS khác nhau không thấy code của nhau trong editor.
- [ ] **Step 6: Commit** `feat(classrooms): per-student live rooms with teacher monitoring and presentation`

### Task 6: Chạy migration và triển khai

- [ ] **Step 1:** Xem lại `DATABASE_URL` đích rồi chạy `npm run db:migrate` trên local; xác nhận bảng `classroom_problem_drafts` tồn tại.
- [ ] **Step 2:** Hỏi người dùng trước khi migrate production (AGENTS.md: không tự chạy migration trên môi trường đích) và trước khi push/merge.
