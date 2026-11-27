<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * CheckController — công cụ duyệt/sửa file qua web (dev tool).
 *
 * Định tuyến qua cơ chế C&M (?c=Check&m=...), KHÔNG dùng Laravel route.
 * KHÔNG qua IAM: đã whitelist ở `api.public_routes`, và allowlist method ở
 * DispatchMiddleware. Tắt cả cụm bằng `DEVTOOLS_ENABLED=false`.
 *
 * Endpoint:
 *   ?c=Check&m=index             → trang Blade (HTML)
 *   ?c=Check&m=tree&path=...     → liệt kê con của 1 thư mục (JSON, lazy-load)
 *   ?c=Check&m=file&path=...     → nội dung 1 file (JSON)
 *   ?c=Check&m=save (POST)       → ghi nội dung file (JSON)
 *   ?c=Check&m=download&path=... → tải file, hoặc nén .zip nếu là thư mục
 *
 * Song sinh với DbController (?c=Db&m=...) — công cụ xem/xoá dữ liệu DB.
 *
 * ⚠️ CẢNH BÁO BẢO MẬT: route này cho phép ĐỌC và GHI file trên server mà
 * KHÔNG cần đăng nhập. Chỉ dùng ở môi trường nội bộ/dev. Không deploy ra public.
 */
class CheckController
{
    /** Kích thước tối đa cho phép mở/sửa 1 file — xem config/devtools.php. */
    private function maxBytes(): int
    {
        return (int) config('devtools.check.max_bytes', 2 * 1024 * 1024);
    }

    /**
     * Thư mục gốc được phép duyệt. Mặc định là CHA của base_path(), tức toàn bộ
     * repo (backend/ + frontend + upload/…). Đổi bằng `devtools.check.root`.
     */
    private function root(): string
    {
        $configured = config('devtools.check.root');

        if (is_string($configured) && $configured !== '') {
            return realpath($configured) ?: base_path();
        }

        return realpath(dirname(base_path())) ?: base_path();
    }

    /**
     * Trang UI (Blade). Trả Response để DispatchMiddleware xuất thẳng HTML,
     * không bị bọc thành JSON.
     */
    public function index(): Response
    {
        return response()->view('check');
    }

    /** Liệt kê thư mục con + file trong 1 folder. Lazy-load theo path. */
    public function tree(Request $request): JsonResponse
    {
        $rel  = (string) $request->query('path', '');
        $real = $this->resolve($rel);

        if ($real === null || !is_dir($real)) {
            return response()->json(['success' => false, 'message' => 'Thư mục không tồn tại.'], 404);
        }

        $entries = [];
        foreach (scandir($real) ?: [] as $name) {
            if ($name === '.' || $name === '..') {
                continue;
            }
            $full = $real . DIRECTORY_SEPARATOR . $name;
            $entries[] = [
                'name' => $name,
                'type' => is_dir($full) ? 'dir' : 'file',
                'path' => $this->toRel($full),
            ];
        }

        // Thư mục trước, file sau; mỗi nhóm sort theo tên (không phân biệt hoa/thường).
        usort($entries, function ($a, $b) {
            if ($a['type'] !== $b['type']) {
                return $a['type'] === 'dir' ? -1 : 1;
            }
            return strcasecmp($a['name'], $b['name']);
        });

        return response()->json([
            'success' => true,
            'path'    => $this->toRel($real),
            'entries' => $entries,
        ]);
    }

    /** Đọc nội dung 1 file để hiển thị/sửa. */
    public function file(Request $request): JsonResponse
    {
        $rel  = (string) $request->query('path', '');
        $real = $this->resolve($rel);

        if ($real === null || !is_file($real)) {
            return response()->json(['success' => false, 'message' => 'File không tồn tại.'], 404);
        }

        $size = filesize($real);
        if ($size > $this->maxBytes()) {
            return response()->json([
                'success'  => true,
                'path'     => $this->toRel($real),
                'editable' => false,
                'reason'   => 'File quá lớn (' . $this->humanSize($size) . '). Tối đa ' . $this->humanSize($this->maxBytes()) . '.',
                'content'  => null,
            ]);
        }

        $content = file_get_contents($real);
        if ($content !== '' && strpos($content, "\0") !== false) {
            return response()->json([
                'success'  => true,
                'path'     => $this->toRel($real),
                'editable' => false,
                'reason'   => 'File nhị phân — không thể hiển thị/sửa dạng text.',
                'content'  => null,
            ]);
        }

        return response()->json([
            'success'   => true,
            'path'      => $this->toRel($real),
            'editable'  => true,
            'writable'  => is_writable($real),
            'size'      => $size,
            'modified'  => date('Y-m-d H:i:s', filemtime($real)),
            'content'   => $content,
        ]);
    }

    /** Ghi nội dung mới vào 1 file đang tồn tại. */
    public function save(Request $request): JsonResponse
    {
        $rel     = (string) $request->input('path', '');
        $content = $request->input('content', null);

        if ($content === null) {
            return response()->json(['success' => false, 'message' => 'Thiếu nội dung (content).'], 422);
        }

        $real = $this->resolve($rel);
        if ($real === null || !is_file($real)) {
            return response()->json(['success' => false, 'message' => 'File không tồn tại — chỉ cho phép sửa file có sẵn.'], 404);
        }

        if (strlen($content) > $this->maxBytes()) {
            return response()->json(['success' => false, 'message' => 'Nội dung quá lớn.'], 422);
        }

        if (!is_writable($real)) {
            return response()->json(['success' => false, 'message' => 'File không có quyền ghi (read-only).'], 403);
        }

        $bytes = file_put_contents($real, $content);
        if ($bytes === false) {
            return response()->json(['success' => false, 'message' => 'Ghi file thất bại.'], 500);
        }

        return response()->json([
            'success'  => true,
            'message'  => 'Đã lưu.',
            'path'     => $this->toRel($real),
            'size'     => $bytes,
            'modified' => date('Y-m-d H:i:s', filemtime($real)),
        ]);
    }

    /**
     * Tải file/thư mục. File → tải thẳng; thư mục → nén .zip rồi tải.
     * Trả BinaryFileResponse (streaming) hoặc JSON lỗi.
     */
    public function download(Request $request): \Symfony\Component\HttpFoundation\Response
    {
        $rel   = (string) $request->query('path', '');
        $token = (string) $request->query('dl', '');   // client dùng để biết download đã bắt đầu
        $real  = $this->resolve($rel);

        if ($real === null) {
            return response()->json(['success' => false, 'message' => 'Không tồn tại.'], 404);
        }

        // ----- File đơn: tải thẳng -----
        if (is_file($real)) {
            return $this->withDlCookie(response()->download($real, basename($real)), $token);
        }

        // ----- Thư mục: nén zip rồi tải -----
        if (is_dir($real)) {
            if (!class_exists(\ZipArchive::class)) {
                return response()->json(['success' => false, 'message' => 'Server thiếu PHP ext-zip.'], 500);
            }

            $base    = basename($real) ?: 'root';
            $zipPath = tempnam(sys_get_temp_dir(), 'check_') . '.zip';

            $zip = new \ZipArchive();
            if ($zip->open($zipPath, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
                return response()->json(['success' => false, 'message' => 'Không tạo được file zip.'], 500);
            }

            $iter = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($real, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::SELF_FIRST
            );
            foreach ($iter as $item) {
                // Local name: giữ tên thư mục gốc làm folder bao ngoài trong zip.
                $localName = $base . '/' . str_replace('\\', '/', substr($item->getPathname(), strlen($real) + 1));
                if ($item->isDir()) {
                    $zip->addEmptyDir($localName);
                } else {
                    $zip->addFile($item->getPathname(), $localName);
                }
            }
            $zip->close();

            return $this->withDlCookie(
                response()->download($zipPath, $base . '.zip')->deleteFileAfterSend(true),
                $token
            );
        }

        return response()->json(['success' => false, 'message' => 'Không tồn tại.'], 404);
    }

    /**
     * Gắn cookie 'check_dl'=token (không httpOnly) vào response tải file.
     * Client poll document.cookie để biết download đã bắt đầu → dừng timer.
     * Cookie này plaintext vì request C&M không đi qua nhóm middleware web (EncryptCookies).
     */
    private function withDlCookie(
        \Symfony\Component\HttpFoundation\Response $response,
        string $token
    ): \Symfony\Component\HttpFoundation\Response {
        if ($token !== '') {
            $response->headers->setCookie(
                \Symfony\Component\HttpFoundation\Cookie::create(
                    'check_dl', $token, 0, '/', null, false, false // secure=false, httpOnly=false
                )
            );
        }
        return $response;
    }

    // ---------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------

    /**
     * Chuyển path tương đối (do client gửi) → path tuyệt đối đã chuẩn hóa,
     * đồng thời CHẶN path traversal ra ngoài root. Trả null nếu không hợp lệ.
     */
    private function resolve(string $rel): ?string
    {
        $root = $this->root();

        // Chuẩn hóa: bỏ ký tự ổ đĩa, gom mọi dấu \ về /, bỏ / thừa đầu chuỗi.
        $rel = str_replace('\\', '/', $rel);
        $rel = preg_replace('#^[A-Za-z]:#', '', $rel); // loại "C:" nếu client lỡ gửi absolute
        $rel = ltrim($rel, '/');

        $full = $rel === '' ? $root : $root . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
        $real = realpath($full);
        if ($real === false) {
            return null;
        }

        // Containment: $real phải là root, hoặc nằm trong root + separator.
        if ($real !== $root && !str_starts_with($real, $root . DIRECTORY_SEPARATOR)) {
            return null;
        }

        return $real;
    }

    /** Path tuyệt đối → tương đối so với root, dùng dấu / cho đồng nhất trên web. */
    private function toRel(string $abs): string
    {
        $root = $this->root();
        $rel  = ltrim(substr($abs, strlen($root)), DIRECTORY_SEPARATOR . '/');
        return str_replace('\\', '/', $rel);
    }

    private function humanSize(int $bytes): string
    {
        if ($bytes >= 1024 * 1024) {
            return round($bytes / 1024 / 1024, 1) . ' MB';
        }
        if ($bytes >= 1024) {
            return round($bytes / 1024, 1) . ' KB';
        }
        return $bytes . ' B';
    }
}
