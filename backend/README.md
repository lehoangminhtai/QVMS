# QVMS backend — Nova & Puro Validation Management

Dựng từ bộ khung base backend (Laravel 12 + C&M routing + IAM). Phần nghiệp vụ DTS cũ (bug/feature/project) đã gỡ;
QVMS chỉ có `Task` và `Master` — xem **API.md**.

- DB riêng: `qvms` (không đụng `dts` hay DB nào khác trên server).
- Giai đoạn 1 **chưa đăng nhập**: `IAM_AUTH_ENABLED=false`, `IAM_PERMISSION_ENABLED=false`, `OTP_ENABLED=false`.
  Bật lại khi FE có login: seed `{IAM_ENDPOINT_PREFIX}?c=User&m=access` (= `/qvms/backend/?c=User&m=access`) bên IAM.
- Chạy local: bật Apache XAMPP → `http://localhost/qvms/backend/?c=Task&m=index`, hoặc `php artisan serve`.

---

# Hạ tầng dùng chung (từ base backend)

Bộ khung dùng lại cho các backend nội bộ. Rút ra từ phần **không đặc thù dự án**
của `mms/backend` và `fg_report/backend`: định tuyến C&M, tích hợp IAM, dev tool
xem file + xem DB, và đường gửi mail báo cáo.

Chép thư mục này ra, đổi tên, viết controller nghiệp vụ — phần hạ tầng đã xong.

---

## 1. Chạy lần đầu

```bash
cp .env.example .env
php artisan key:generate       # APP_KEY (mã hoá của Laravel)
# Sửa .env: DB_*, API_BASE_URL, APP_KEY_JWT
php artisan migrate
php artisan serve              # hoặc trỏ vhost vào thư mục này
```

`APP_KEY_JWT` **phải trùng secret của IAM**, nếu không mọi token đều 401.
Nó KHÁC `APP_KEY` — đừng nhầm.

Kiểm tra nhanh sau khi dựng:

| Việc cần kiểm | Gọi |
|---|---|
| Pipeline sống chưa | `?c=Ping&m=index` (401 nếu chưa có token — đúng) |
| Đăng nhập qua IAM | `POST ?c=Auth&m=login` `{username, password}` |
| SMTP thông chưa | `?c=Mail&m=test&to=ban@congty.com` |
| Xem file trên server | `?c=Check&m=index` |
| Xem/sửa DB | `?c=Db&m=index` |

---

## 2. Định tuyến C&M

Không dùng Laravel router. Mọi request vào cùng một URL, **controller và method
nằm trên query string**:

```
GET  /?c=WorkOrder&m=index
POST /?c=WorkOrder&m=store
```

Pipeline (khai báo ở `bootstrap/app.php`, tất cả là global middleware và chạy
**trước** khi router match):

```
Cors                    → preflight + header CORS            (config/cors.php)
QueryRouteMiddleware    → đọc ?c= &m= vào request attributes
IamAuthMiddleware       → verify JWT của IAM, dựng AuthContext
IamPermissionMiddleware → hỏi IAM: role này có được gọi endpoint không
DispatchMiddleware      → đối chiếu ALLOWLIST rồi gọi Controller@method
```

### Thêm một endpoint mới

1. Viết method trong `app/Http/Controllers/FooController.php`
2. Thêm vào `DispatchMiddleware::ALLOWLIST`:
   ```php
   'Foo' => ['index', 'store', 'update', 'destroy'],
   ```
3. Nếu chạy IAM permission: seed `/{prefix}/?c=Foo&m=index` vào bảng `apis` của IAM

**ALLOWLIST là hàng rào bảo mật, không phải mục lục cho vui.** Method không có
trong đó thì gọi không tới, kể cả khi controller có method đó. Đây là thứ chặn
việc ai đó đoán ra `?c=Db&m=truncate`.

Response chuẩn hoá bởi `DispatchMiddleware`: trả `Response` thì xuất nguyên,
trả `Resource` thì gọi `->response()`, còn lại `response()->json()`.
`ValidationException` → 422, `Throwable` → 500 (kèm trace khi `APP_DEBUG`).

---

## 3. IAM — định danh và phân quyền

Backend này **không có bảng user, không tự phát hành JWT**. Toàn bộ định danh
đến từ IAM; ở đây chỉ verify chữ ký HS256 + hạn dùng.

| Lớp | File | Cờ tắt |
|---|---|---|
| Xác thực | `IamAuthMiddleware` | `IAM_AUTH_ENABLED` |
| Phân quyền theo endpoint | `IamPermissionMiddleware` | `IAM_PERMISSION_ENABLED` |
| OTP cho hành động ghi | `VerifiesOtp` + `IAM\Otp` | `OTP_ENABLED` |
| Tra UUID → tên | `Services\Iam\UserDirectory` | `IAM_USER_LOOKUP_ENABLED` |

Mọi lớp đều **fail-close**: IAM chết thì chặn, không phải cho qua. Ngoại lệ duy
nhất là `UserDirectory` (chỉ mất cột tên hiển thị, không chặn đọc dữ liệu).

### Lấy người đang thao tác

```php
class FooController extends Controller
{
    use ResolvesActor;          // hoặc ResolvesAuthContext nếu cần cả object

    public function store(Request $request)
    {
        $actor = $this->resolveActor($request);
        // $actor['id'] = UUID (JWT sub) → lưu vào created_by
        // $actor['name'] = fullname, fallback username
    }
}
```

**Quy ước: `created_by`/`updated_by` lưu UUID**, lúc đọc thì `UserDirectory`
tra ra tên. Đừng lưu username — người ta đổi username là mất dấu vết.

### Endpoint công khai

Khai ở `config/api.php` → `public_routes`, **một danh sách cho cả hai middleware
IAM** (`Check@*` = mọi method của Check). Mỗi dòng thêm vào đây là một endpoint
ai cũng gọi được — chỉ nên có `Auth@*`, dev tool, và trang Blade chỉ-đọc.

### OTP cho hành động quan trọng

```php
use VerifiesOtp;

try {
    $this->ensureOtp($request, $actor);   // ném RuntimeException nếu sai
} catch (\RuntimeException $e) {
    return $this->otpFailed($e);          // 422
}
```
Rule validate field `otp` lấy từ `Otp::rule()` để bật/tắt theo cờ ở một chỗ.

---

## 4. Dev tool: `?c=Check` và `?c=Db`

Hai công cụ web nội bộ, **không cần đăng nhập** — xem `DEVTOOLS.md`.

- **Check** — cây thư mục, xem/sửa file, tải file hoặc nén cả thư mục thành zip
- **Db** — "DBeaver mini": xem cấu trúc/dữ liệu, chạy SELECT, thêm/sửa/xoá dòng
  (có hoàn tác), truncate, **dump ra .sql (full hoặc chỉ cấu trúc)**, xuất CSV

⚠️ **Đặt `DEVTOOLS_ENABLED=false` khi deploy ra môi trường thật.** Mặc định cờ
này tự tắt khi `APP_ENV=production`.

---

## 5. Gửi mail

Cấu hình SMTP ở `.env` (`MAIL_*`), phần "báo cáo nào gửi cho ai" ở
`config/report_mail.php`.

```bash
php artisan report:send-daily                  # chụp dashboard hôm qua rồi gửi
php artisan report:send-daily --date=2026-08-09
php artisan report:send-daily --no-screenshot  # chỉ gửi bảng số
php artisan report:clean-screenshots           # dọn ảnh cũ
```

Ảnh chụp bằng **Chrome headless** (`DashboardScreenshot`), không cần Node. Trang
được chụp phải mở được không cần đăng nhập — Chrome không mang theo Bearer token.

Số liệu trong mail do dự án cung cấp: viết class implement
`App\Contracts\ReportKpiProvider`, trỏ vào `report_mail.kpi_provider`. Không khai
thì mail chỉ có ảnh chụp.

Đặt lịch: bỏ comment trong `routes/console.php` + một cron
`php artisan schedule:run` mỗi phút.

---

## 6. Có sẵn để dùng lại

| Thứ | Đường dẫn |
|---|---|
| Sort động an toàn (allowlist cột) | `Repositories\Concerns\Sortable` |
| Gọi HTTP ra ngoài | `api_request()` — `app/Helpers/ApiRequest.php` |
| Ký/giải JWT HS256 | `app/Helpers/JwtHelper.php` |
| Parse JSON gửi kèm `text/plain` | `Http\Traits\ParsesPlainTextJson` |
| Import/Export Excel | `maatwebsite/excel` (đã có trong composer) |

---

## 7. Test

```bash
php artisan test
```

`tests/TestCase.php` tự gắn Bearer token hợp lệ cho **mọi** request test.
`phpunit.xml` tắt sẵn IAM/OTP/user-lookup: cả ba đi qua `api_request()` (curl
thô) nên `Http::fake()` **không chặn được** — bật lên là test treo chờ timeout.
Cần test chính middleware đó thì bật lại bằng `config()` trong `setUp()`, xem
`tests/Feature/IamAuthTest.php`.

Ba bộ test có sẵn giữ đúng phần hạ tầng, giữ lại khi làm dự án mới:
`PipelineTest` (allowlist), `IamAuthTest` (token), `DevToolsTest` (hàng rào của
Check/Db).

---

## 8. Dọn trước khi giao dự án

- [ ] `DEVTOOLS_ENABLED=false` trong `.env` production
- [ ] Xoá `PingController` + dòng `'Ping'` trong ALLOWLIST
- [ ] Gỡ `Mail@test` khỏi `api.public_routes`
- [ ] Đặt `IAM_ENDPOINT_PREFIX` đúng, seed endpoint vào bảng `apis` của IAM,
      rồi bật `IAM_PERMISSION_ENABLED=true`
- [ ] `CORS_ALLOWED_ORIGINS` liệt kê đúng origin của FE (đừng để `*`)
- [ ] `APP_DEBUG=false` (trace lỗi đang được trả về trong response JSON)
