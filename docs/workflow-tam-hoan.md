# QVMS – Workflow Submit / ký duyệt và chế độ manual

Cập nhật: 2026-11-30

**Workflow đang BẬT** (FE `WORKFLOW = true`, BE `QVMS_WORKFLOW` mặc định `true`). Từ 2026-11-28 tới 2026-11-30 app chạy chế độ **manual** để thử nghiệm; dữ liệu nhập trong thời gian đó cần dọn (xem [Cách bật lại](#cách-bật-lại), bước 3).

## Trên Gantt

- **Ô Documents** của task Doc Not Started: chủ task thấy một ô nhập viền nét đứt có icon bút. Nhập số tài liệu → Enter (hoặc nút ➤) → popup xác nhận → Submit: task sang Pending, Document Submission = hôm nay.
- **Ô approver**:
  - đã ký: dấu tick xanh tròn;
  - đang chờ người đó ký (task Pending): ô tô vàng, icon đồng hồ cát;
  - chờ chính người đang đăng nhập ký: ô tô xanh, nút tròn ✓ — click là ký luôn;
  - task chưa Submit: chấm xám (chưa ký được).
- **Menu chuột phải**: Edit / Delete chỉ hiện với chủ task khi chưa Submit, hoặc ADMIN.
- Kéo đổi thứ tự dòng vẫn theo role (mọi WORKER / ADMIN), không theo chủ task.

## Family / Lines / Process nhập tay

Master Data chỉ còn **Items & Type** và **Users**. Family / Lines / Process gõ tay trong form tạo/sửa task, có gợi ý là các giá trị task đang dùng (theo thứ tự trên Gantt).

- Server chuẩn hoá khi lưu: bỏ khoảng trắng thừa, và nếu trùng (không phân biệt hoa thường) với giá trị đã có thì lấy đúng cách viết đó ("  nova " → "Nova"). Nhờ vậy Gantt không tách một nhóm thành hai.
- Thứ tự nhóm trên Gantt không phụ thuộc Master Data: nhóm xếp theo lần xuất hiện đầu tiên (sort_order nhỏ nhất của các task trong nhóm), nên giá trị mới gõ tay hiện ở cuối, kéo thả dòng vẫn đổi được thứ tự.
- Dòng cũ kind `families` / `lines` / `processes` trong bảng `master_values` không còn được dùng (để nguyên, xoá lúc nào cũng được).

## Chế độ manual (khi `WORKFLOW = false`)

- **Phân quyền chỉ theo role**, không theo người:
  - WORKER (và ADMIN) được tạo, sửa và xoá **mọi** task, ở bất kỳ trạng thái nào.
  - APPROVER được ký, nhận xét và đặt lại **bất kỳ** ô approver nào, không cần chờ Submit.
- **Không có nút Submit** (popup chi tiết, drawer Gantt). Nếu gọi API `Task@submit` thì server trả 409 `workflow_off`.
- **Status, Document Owner, Document Submission nhập tay** trong form tạo/sửa task. Owner mặc định là người tạo, vẫn đổi được. Task Run không có ô Status.
- **Không có chuyển trạng thái tự động**:
  - Ký đủ chữ ký không tự chuyển sang Completed.
  - Đặt lại một chữ ký không tự mở lại task.
- **Vẫn áp dụng**: task Run không cần ký (server từ chối ký) và không có status (hiện "—").

## Trạng thái & quy trình Submit

Task Doc chỉ có 3 trạng thái. Khi workflow bật, mọi chuyển đổi do workflow làm; không ai đổi status bằng tay.

```mermaid
stateDiagram-v2
    [*] --> NOT_STARTED: tạo task
    NOT_STARTED --> PENDING_APPROVAL: Submit
    NOT_STARTED --> COMPLETED: Submit khi không có approver / đã ký đủ
    PENDING_APPROVAL --> COMPLETED: người cuối cùng ký
    COMPLETED --> PENDING_APPROVAL: reset một chữ ký
```

1. **Tạo task** → NOT_STARTED. Document Owner là người tạo. Document Submission để trống.
2. **Chuẩn bị Submit**:
   - Chủ task điền Documents ngay cạnh nút Submit trong popup chi tiết (bắt buộc, tối đa 100 ký tự).
   - Bấm Submit → hiện popup xác nhận, gồm tiêu đề mail và danh sách người nhận.
3. **Khi Submit**, server:
   - lưu Documents và đặt Document Submission = hôm nay;
   - chuyển sang PENDING_APPROVAL (hoặc thẳng COMPLETED nếu không có approver hay đã ký đủ);
   - ghi lịch sử UPDATED, STATUS_CHANGED, DOCUMENT_SUBMITTED.
4. **Submit lần hai** → 409 `already_submitted`. Câu UPDATE có điều kiện nên bấm đúp vẫn an toàn.

## Phân quyền theo chủ task

Chủ task là **Document Owner**, tự gán bằng tên hiển thị của người tạo task. Không sửa được qua form.

| Hành động | Chủ task (WORKER), chưa Submit | Chủ task, đã Submit | WORKER khác | ADMIN |
| --- | --- | --- | --- | --- |
| Sửa task (form, kéo thanh Gantt, sửa trên dòng Gantt) | Được | Không (403 `task_locked`) | Không (403 `not_your_task`) | Được |
| Xoá task | Được | Không | Không | Được |
| Submit | Được (task Doc, Documents không trống) | Không (409 `already_submitted`) | Không | Được |
| Đổi Status / Owner / Submission bằng tay | Không | Không | Không | Không (chỉ qua workflow) |

- Trên Gantt, menu chuột phải của người không có quyền sửa chỉ có **View details**.
- Có 32 task cũ không có Document Owner. Khi bật lại workflow, chỉ ADMIN sửa được các task này.

## Ký duyệt

Mỗi approver chỉ có 2 trạng thái: **PENDING** (chờ ký) và **APPROVED** (đã ký). Không có Reject.

1. Chỉ ký được **dòng của chính mình**, tức tên approver phải trùng tên user đăng nhập. Nếu không → 403 `not_your_approval`.
2. Chỉ ký được khi task đang **PENDING_APPROVAL**. Chưa Submit → 409 `not_submitted`. Nhận xét (Comment) thì lúc nào cũng được.
3. Người cuối cùng ký xong → task **tự chuyển COMPLETED** và ghi lịch sử STATUS_CHANGED.
4. Đặt lại (Reset) chữ ký:
   - Ai được reset: chính approver đó, hoặc ADMIN reset của bất kỳ ai.
   - Nếu task đang COMPLETED → **tự về PENDING_APPROVAL**.
5. ADMIN sửa chữ ký trong form thì status cũng được tính lại theo luật 3 và 4. Sửa các field khác thì status giữ nguyên, nên task COMPLETED import về thiếu chữ ký không bị mở lại.

Gửi mail cho approver khi Submit: chưa làm. Xem doc "QVMS – Gửi mail cho người duyệt khi Submit task", còn 8 câu hỏi mở.

## Task Run

Task Run nằm ngoài workflow. Các luật dưới đây **vẫn đang áp dụng**, kể cả ở chế độ manual:

- Không Submit (422 `no_submit_needed`) và không ký (422 `no_approval_needed`).
- Không có Status và Document Submission:
  - giao diện hiện "—";
  - trong DB lưu NOT_STARTED / null.
- Ô approver tô xám trên bảng và trên Gantt.
- Dashboard chỉ đếm task Doc cho KPI trạng thái.
- Lọc theo Status / Approval chỉ trả về task Doc.

## Cách bật lại

1. **FE**: trong `src/lib/workflow.ts`, đặt `WORKFLOW = true`.
2. **BE**: trong `.env`, đặt `QVMS_WORKFLOW=true`, rồi chạy `php artisan config:clear` nếu config đang được cache. Cờ được đọc ở `config/api.php` → `workflow`.
3. **Dọn dữ liệu nhập tay trong lúc thử nghiệm**. Viết migration hoặc script và chạy trước khi bật:
   - task PENDING_APPROVAL hoặc COMPLETED nhưng chưa có Document Submission;
   - task COMPLETED nhưng chưa đủ chữ ký, và task PENDING_APPROVAL đã đủ chữ ký;
   - task không có Document Owner (32 task cũ, cộng các task bị xoá owner trong lúc thử);
   - chữ ký do người khác ký hộ (xem lịch sử APPROVED theo `updated_by`).

Những chỗ code đọc cờ:

| Nơi | Tác dụng khi bật |
| --- | --- |
| `AuthProvider.tsx` (`editTask`, `deleteTask`, `sign`, `reset`) | Chỉ chủ task sửa/xoá được khi chưa Submit; mỗi approver chỉ ký dòng của mình |
| `TaskFormDialog.tsx` | Hiện Documents + nút Submit và popup xác nhận; ẩn ô Status / Owner / Submission (thành ô khoá) |
| `TaskDetailDrawer.tsx` | Hiện nút Submit |
| `TaskApprovals.tsx` | Nút ký bị khoá cho tới khi task là PENDING_APPROVAL |
| `TaskService.php` (`create`, `update`, `approval`, `submit`, `assertOwner`, `assertEditable`, `destroy`) | Ép NOT_STARTED và owner khi tạo; giữ owner/submission khi sửa; kiểm tra chủ task; ký sau Submit; tự tính status (`settle`) |

### Kiểm tra sau khi bật

- [ ] WORKER A không sửa / xoá / Submit được task của WORKER B.
- [ ] Đã Submit → chủ task không sửa được nữa, ADMIN vẫn sửa được.
- [ ] Không ký được trước khi Submit; không ký được dòng của người khác.
- [ ] Người cuối cùng ký → Completed; reset một chữ ký → về Pending.
- [ ] Không Submit và không ký được task Run.
- [ ] Menu chuột phải trên Gantt chỉ hiện Edit / Delete với chủ task (khi chưa Submit) hoặc ADMIN.
