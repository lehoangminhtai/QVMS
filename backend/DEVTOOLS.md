# Dev tool: Check & Db

Hai công cụ web nội bộ đi kèm base, mở thẳng bằng trình duyệt:

| | URL | Việc |
|---|---|---|
| **Check** | `?c=Check&m=index` | Duyệt cây thư mục, xem/sửa file, tải file & zip thư mục |
| **Db** | `?c=Db&m=index` | Xem cấu trúc/dữ liệu, chạy SELECT, thêm/sửa/xoá dòng, dump `.sql` |

---

## ⚠️ Đọc trước khi deploy

Cả hai **KHÔNG qua IAM**: ai mở được URL là đọc/ghi được file trên server và dữ
liệu trong DB. Đây là đánh đổi có chủ ý — chúng tồn tại để sửa nhanh khi máy chủ
nằm trong xưởng, không có SSH, không có DBeaver.

```env
DEVTOOLS_ENABLED=false      # .env của môi trường thật
```

Cờ này mặc định **tự tắt khi `APP_ENV=production`**. Bật lại chỉ khi thật cần và
nhớ tắt sau. `DispatchMiddleware` chặn ở tầng dispatch nên tắt là chặn sạch,
không phụ thuộc vào `api.public_routes`.

---

## 1. Check — file

| Endpoint | Việc |
|---|---|
| `?c=Check&m=tree&path=` | Liệt kê con của một thư mục (lazy-load từng cấp) |
| `?c=Check&m=file&path=` | Đọc nội dung một file |
| `?c=Check&m=save` (POST) | Ghi đè nội dung file **đang tồn tại** |
| `?c=Check&m=download&path=` | Tải file, hoặc nén cả thư mục thành `.zip` |

Hàng rào:

- **Chống path traversal**: mọi path client gửi đều qua `realpath()` rồi kiểm
  "có nằm trong root không". Ra ngoài root → 404. Ký tự ổ đĩa bị cắt bỏ.
- **Root mặc định** là *cha* của `base_path()` — tức cả repo (backend + FE +
  upload). Thu hẹp bằng `DEVTOOLS_CHECK_ROOT`.
- **Chỉ sửa file có sẵn**, không tạo file mới, không xoá (giảm thiệt hại khi bị lạm dụng).
- File > 2 MB hoặc file nhị phân → chỉ xem thông tin, không cho sửa.

---

## 2. Db — dữ liệu

### Đọc

| Endpoint | Việc |
|---|---|
| `m=tables` | Danh sách bảng + số dòng + thông tin kết nối |
| `m=structure&table=` | Cột + index |
| `m=ddl&table=` | Câu `CREATE TABLE` |
| `m=data&table=` | Dữ liệu phân trang, có sort/search/filter |
| `m=query` (POST) | Chạy câu SELECT tự viết |
| `m=exportCsv&table=` | Xuất CSV theo đúng filter đang xem |
| **`m=dumpSql&tables=`** | **Xuất `.sql`: full (CREATE + INSERT) hoặc chỉ cấu trúc** |

`m=dumpSql` là cách lấy bản sao DB khi không có `mysqldump` trên máy:
`?c=Db&m=dumpSql` (tất cả bảng), `&tables=a,b` (chọn bảng),
`&structure_only=1` (chỉ schema).

Ô SQL **chỉ đọc**: chặn theo danh sách từ khoá ghi (`insert`, `update`, `delete`,
`drop`, `alter`, `into`, `set`…) sau khi đã bóc chuỗi/literal ra để không bị lừa
bằng `SELECT 'delete'`. Không có `LIMIT` thì tự ép `LIMIT 200`.

### Ghi

| Endpoint | Chốt an toàn |
|---|---|
| `m=insertRow` | Snapshot → hoàn tác được |
| `m=updateRow` | **Khoá lạc quan**: gửi kèm `original`, người khác sửa trước → 409, không ghi đè |
| `m=deleteRow` | Snapshot → hoàn tác được |
| `m=undo` | Đắp lại từ snapshot |
| `m=truncate` | Phải gõ đúng **tên bảng** để xác nhận (nhiều bảng: gõ `XOA HET`) |
| `m=deleteRows` | Xoá theo filter, xem trước số dòng bằng `m=countRows` |

Ba tầng chặn khi ghi:

1. **Bảng hệ thống** (`devtools.db.system_tables`, mặc định `migrations`) — cấm
   tuyệt đối. Mất dòng trong `migrations` là hỏng schema, không chỉ mất dữ liệu.
2. **Cột sinh tự động / auto-increment** — không đặt tay được.
3. **Cột dẫn xuất** (`devtools.db.derived_columns`) — cột do service tự tính lại
   từ bảng khác. Sửa tay gần như luôn sai: hoặc bị lần tính lại kế tiếp đè mất,
   hoặc lệch âm thầm. Mở khoá bằng `force_derived=1` ("sửa liều" trên UI).

Khai báo cột dẫn xuất cho dự án ở `config/devtools.php`:

```php
'derived_columns' => [
    'orders' => ['completed_qty', 'balance_qty', 'hit_miss'],
],
```

### Nhật ký & hoàn tác

Mọi thao tác ghi theo dòng đều append một dòng JSON (trước/sau/IP/thời điểm) vào
`storage/logs/db-tool-audit.log` (đổi bằng `DEVTOOLS_DB_AUDIT_PATH`). Đây là thứ
bù lại cho việc tool không có đăng nhập: ít nhất khôi phục được và biết máy nào
đã làm. Hoàn tác cùng một `undo_id` lần thứ hai → 409.

**Truncate và deleteRows KHÔNG có snapshot** — xoá là mất. Chốt chặn duy nhất là
gõ tên bảng.
