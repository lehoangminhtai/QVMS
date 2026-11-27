<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class QueryRouteMiddleware
{
    /**
     * Handle an incoming request.
     * Extracts 'c' and 'm' from query parameters and stores them in request attributes.
     */
    public function handle(Request $request, Closure $next): Response
    {
        // Chỉ áp dụng C&M routing cho prefix /api → để route web (Blade) chạy bình thường.
        // if (!str_starts_with('/' . ltrim($request->path(), '/'), '/api')) {
        //     $request->attributes->set('cm_skip', true);
        //     return $next($request);
        // }

        $controller = $request->query('c');
        $method = $request->query('m');

        if (!$controller || !$method) {
            return response()->json([
                'success' => false,
                'error'   => 'Bad Request',
                'message' => 'Missing routing parameters. Both ?c=Controller and ?m=method are required.'
            ], 400);
        }

        // Store into request attributes for downstream middleware
        $request->attributes->set('route_controller', $controller);
        $request->attributes->set('route_method', $method);

        return $next($request);
    }
}
