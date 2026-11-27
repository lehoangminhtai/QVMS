<?php

namespace App\Http\Traits;

use App\Auth\AuthContext;
use Illuminate\Http\Request;

/**
 * ResolvesAuthContext
 *
 * A convenience trait for controllers that need access to
 * the authenticated user's identity. Mix into any controller
 * to get clean, typed access to the AuthContext set by IamAuthMiddleware.
 *
 * Usage:
 *   class MyController extends Controller
 *   {
 *       use ResolvesAuthContext;
 *
 *       public function index(Request $request)
 *       {
 *           $auth   = $this->authContext($request);
 *           $userId = $this->authUserId($request);
 *       }
 *   }
 */
trait ResolvesAuthContext
{
    /**
     * Get the full AuthContext for this request.
     * Throws if middleware has not attached it (should never happen in guarded routes).
     */
    protected function authContext(Request $request): AuthContext
    {
        $ctx = $request->attributes->get('auth_context');

        if (!$ctx instanceof AuthContext) {
            abort(500, 'AuthContext not found. Is IamAuthMiddleware applied?');
        }

        return $ctx;
    }

    /**
     * Shortcut to get just the user UUID (the most common need).
     */
    protected function authUserId(Request $request): string
    {
        return $this->authContext($request)->userId;
    }

    /**
     * Shortcut to check if the current user has the admin role.
     */
    protected function isAdmin(Request $request): bool
    {
        return $this->authContext($request)->isAdmin();
    }
}
