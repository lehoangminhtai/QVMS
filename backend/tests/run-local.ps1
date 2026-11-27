<#
    Chạy test suite khi mã nguồn nằm trên ổ mạng ánh xạ (Z:).

    VÌ SAO CẦN FILE NÀY
    `php artisan test` chết ngay từ đầu với:
        Cannot open bootstrap script "Z:\...\vendor/autoload.php"
    Nguyên nhân: trên ổ mạng ánh xạ, hàm is_readable() của PHP luôn trả về false,
    kể cả với file đọc được bình thường bằng fopen()/require. PHPUnit dùng
    is_readable() để kiểm file bootstrap nên dừng trước khi chạy test nào.

    CÁCH LÁCH
    Sinh file bootstrap + file cấu hình PHPUnit vào %TEMP% (ổ nội bộ, is_readable
    hoạt động bình thường), rồi từ đó `require` ngược sang vendor/autoload.php
    trên ổ mạng — require KHÔNG dùng is_readable nên đọc được.

    CÁCH DÙNG
        .\tests\run-local.ps1                  # chạy toàn bộ
        .\tests\run-local.ps1 -Filter Pipeline # lọc theo tên

    GIỚI HẠN CÒN LẠI
    PhpSpreadsheet cũng chặn bằng cùng cơ chế is_readable(), nên test nào đọc
    file Excel nằm trên ổ mạng sẽ đỏ — kể cả qua script này khi test dùng
    Storage::fake() (fake() ép root về storage_path(), tức vẫn trên ổ mạng).
    Muốn xanh hết thì chép mã nguồn về ổ nội bộ rồi chạy `php artisan test`.

    Khi dự án chạy trên ổ nội bộ (C:, D:) thì BỎ QUA file này — dùng thẳng
    `php artisan test`.
#>
param(
    [string]$Filter = ''
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot          # .../backend
$work = Join-Path $env:TEMP 'base-phpunit'
New-Item -ItemType Directory -Force -Path $work | Out-Null

$bootstrap = Join-Path $work 'bootstrap.php'
$config    = Join-Path $work 'phpunit.xml'
$autoload  = (Join-Path $root 'vendor\autoload.php') -replace '\\', '/'

@"
<?php
// Sinh tự động bởi tests/run-local.ps1 — đừng sửa tay.
require '$autoload';
"@ | Out-File -Encoding utf8 $bootstrap

# Giữ ĐỒNG BỘ với phpunit.xml — sửa cờ ở đó thì sửa cả ở đây.
@"
<?xml version="1.0" encoding="UTF-8"?>
<phpunit xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         bootstrap="$bootstrap"
         colors="true">
    <testsuites>
        <testsuite name="Unit">
            <directory>$root\tests\Unit</directory>
        </testsuite>
        <testsuite name="Feature">
            <directory>$root\tests\Feature</directory>
        </testsuite>
    </testsuites>
    <php>
        <env name="APP_ENV" value="testing"/>
        <env name="APP_BASE_PATH" value="$root"/>
        <env name="APP_MAINTENANCE_DRIVER" value="file"/>
        <env name="BCRYPT_ROUNDS" value="4"/>
        <env name="BROADCAST_CONNECTION" value="null"/>
        <env name="CACHE_STORE" value="array"/>
        <env name="DB_CONNECTION" value="sqlite"/>
        <env name="DB_DATABASE" value=":memory:"/>
        <env name="MAIL_MAILER" value="array"/>
        <env name="QUEUE_CONNECTION" value="sync"/>
        <env name="LOG_CHANNEL" value="null"/>
        <env name="SESSION_DRIVER" value="array"/>
        <env name="APP_KEY_JWT" value="testing-jwt-secret-must-be-32-chars-long"/>
        <env name="IAM_AUTH_ENABLED" value="false"/>
        <env name="IAM_PERMISSION_ENABLED" value="false"/>
        <env name="IAM_USER_LOOKUP_ENABLED" value="false"/>
        <env name="OTP_ENABLED" value="false"/>
        <env name="DEVTOOLS_ENABLED" value="true"/>
    </php>
</phpunit>
"@ | Out-File -Encoding utf8 $config

Push-Location $root
try {
    if ($Filter -ne '') {
        php vendor\bin\phpunit -c $config --filter $Filter
    } else {
        php vendor\bin\phpunit -c $config
    }
} finally {
    Pop-Location
}
