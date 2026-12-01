<?php

namespace App\Support;

/**
 * "Today" as the USER's calendar sees it (FE sends `X-Client-Date: yyyy-mm-dd` on every call), so a submission
 * made in China / Japan / … near midnight gets their date, not the server's (Asia/Ho_Chi_Minh).
 * Trusted only within ±1 day of the server's date (any real timezone); otherwise the server's date.
 */
final class ClientDate
{
    public static function today(): string
    {
        $server = now()->toDateString();
        $client = (string) request()?->header('X-Client-Date', '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $client) || !checkdate((int) substr($client, 5, 2), (int) substr($client, 8, 2), (int) substr($client, 0, 4))) {
            return $server;
        }
        $diff = abs((strtotime($client) - strtotime($server)) / 86400);

        return $diff <= 1 ? $client : $server;
    }
}
