<?php

use Illuminate\Support\Facades\Log;

if (!function_exists('api_request')) {
    /**
     * Gọi HTTP request đến IAM (hoặc bất kỳ external API nào).
     *
     * @param string      $method       GET | POST | PUT | PATCH | DELETE
     * @param string      $endpoint     Path hoặc full URL. Nếu là path, ghép vào api.api_base_url.
     * @param array       $data         Body (POST/PUT/...) hoặc query string (GET).
     * @param array       $headers      Extra headers dạng ["Key: Value"] hoặc ["Key" => "Value"].
     * @param string|null $bearerToken  Nếu có → tự thêm "Authorization: Bearer <token>".
     *
     * @return array { status: int, error: string|null, body: mixed, raw: string, headers: array }
     */
    function api_request(string $method, string $endpoint, array $data = [], array $headers = [], ?string $bearerToken = null): array
    {
        $baseUrl = rtrim(config('api.api_base_url'), '/');

        // Build URL
        if (preg_match('#^https?://#', $endpoint)) {
            $url = $endpoint;
        } else {
            $url = $baseUrl . '/' . ltrim($endpoint, '/');
        }

        Log::debug("API REQUEST → {$method} {$url}");

        $ch = curl_init();
        $method = strtoupper($method);

        switch ($method) {
            case 'POST':
                curl_setopt($ch, CURLOPT_POST, true);
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
                break;
            case 'PUT':
            case 'PATCH':
            case 'DELETE':
                curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
                curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));
                break;
            case 'GET':
                if (!empty($data)) {
                    $url .= (strpos($url, '?') === false ? '?' : '&') . http_build_query($data);
                }
                break;
        }

        curl_setopt($ch, CURLOPT_URL, $url);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_HEADER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, 10);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 5);

        $defaultHeaders = [
            'Content-Type: application/json',
            'Accept: application/json',
        ];

        // Thêm Authorization header nếu có token
        if ($bearerToken !== null) {
            $defaultHeaders[] = 'Authorization: Bearer ' . $bearerToken;
        }

        $merged = array_merge($defaultHeaders, $headers);
        $formatted = [];
        foreach ($merged as $k => $v) {
            $formatted[] = is_string($k) ? "$k: $v" : $v;
        }
        curl_setopt($ch, CURLOPT_HTTPHEADER, $formatted);

        $response = curl_exec($ch);

        if ($response === false) {
            $error = curl_error($ch);
            curl_close($ch);

            Log::error("API REQUEST ERROR: {$error}");

            return [
                'status'  => 0,
                'error'   => $error,
                'body'    => null,
                'raw'     => null,
                'headers' => [],
            ];
        }

        $httpCode   = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        $rawHeader  = substr($response, 0, $headerSize);
        $rawBody    = substr($response, $headerSize);

        curl_close($ch);

        Log::debug("API RESPONSE ({$httpCode}): " . $rawBody);

        return [
            'status'  => $httpCode,
            'error'   => null,
            'body'    => json_decode($rawBody, true),
            'raw'     => $rawBody,
            'headers' => explode("\r\n", trim($rawHeader)),
        ];
    }
}
