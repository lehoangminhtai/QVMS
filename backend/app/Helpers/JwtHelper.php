<?php

if (!function_exists('base64url_decode_jwt')) {
    /**
     * Decode a Base64URL-encoded string (JWT segment).
     */
    function base64url_decode_jwt(string $data): string
    {
        $remainder = strlen($data) % 4;
        if ($remainder) {
            $data .= str_repeat('=', 4 - $remainder);
        }
        return base64_decode(strtr($data, '-_', '+/'));
    }
}

if (!function_exists('jwt_decode_manual')) {
    /**
     * Decode and verify an HS256 JWT.
     *
     * @throws \Exception on any validation failure
     * @return array The decoded payload
     */
    function jwt_decode_manual(string $jwt, string $secret): array
    {
        $parts = explode('.', $jwt);

        if (count($parts) !== 3) {
            throw new Exception('Invalid token format');
        }

        [$headerB64, $payloadB64, $signatureB64] = $parts;

        $header  = json_decode(base64url_decode_jwt($headerB64), true);
        $payload = json_decode(base64url_decode_jwt($payloadB64), true);

        if (!$header || !$payload) {
            throw new Exception('Invalid token encoding');
        }

        if (($header['alg'] ?? '') !== 'HS256') {
            throw new Exception('Unsupported JWT algorithm');
        }

        $expectedSignature = rtrim(strtr(
            base64_encode(hash_hmac('sha256', "$headerB64.$payloadB64", $secret, true)),
            '+/', '-_'
        ), '=');

        if (!hash_equals($expectedSignature, $signatureB64)) {
            throw new Exception('Signature verification failed');
        }

        // --- PRESERVED USER CHECK ---
        if (isset($payload['exp']) && $payload['exp'] < time()) {
            throw new Exception('Token expired');
        }
        // ---------------------------

        return $payload;
    }
}

if (!function_exists('get_jwt_sub')) {
    /**
     * Decode a JWT and return the "sub" (user UUID).
     *
     * @throws \Exception On any failure
     */
    function get_jwt_sub(string $token): string
    {
        $secret  = config('app.key_jwt');
        $payload = jwt_decode_manual($token, $secret);

        $uuid = $payload['sub'] ?? null;

        if (empty($uuid)) {
            throw new Exception('UUID (sub) not found in token payload');
        }

        return $uuid;
    }
}

if (!function_exists('jwt_decode_full')) {
    /**
     * Decode a JWT and return the FULL payload array.
     *
     * @throws \Exception On any failure
     */
    function jwt_decode_full(string $token): array
    {
        $secret = config('app.key_jwt');
        return jwt_decode_manual($token, $secret);
    }
}

if (!function_exists('base64url_encode_jwt')) {
    /** Base64URL-encode a string (JWT segment) — không padding, đổi +/ thành -_. */
    function base64url_encode_jwt(string $data): string
    {
        return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
    }
}

if (!function_exists('jwt_encode_manual')) {
    /**
     * Ký một JWT HS256 — mirror đúng thuật toán của IAM (application/libraries/Jwt.php).
     *
     * CHỈ dùng để mint token giả trong test (xem tests/TestCase.php). Production
     * KHÔNG BAO GIỜ tự phát hành JWT — token thật luôn đến từ IAM
     * (POST ?c=AuthController&m=login), backend này chỉ verify.
     */
    function jwt_encode_manual(array $payload, string $secret): string
    {
        $headerB64  = base64url_encode_jwt(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $payloadB64 = base64url_encode_jwt(json_encode($payload));

        $signature = hash_hmac('sha256', "{$headerB64}.{$payloadB64}", $secret, true);

        return "{$headerB64}.{$payloadB64}." . base64url_encode_jwt($signature);
    }
}