<?php

namespace App\Http\Traits;

use App\Auth\AuthContext;
use Illuminate\Http\Request;

/**
 * ResolvesActor — get current actor from IAM auth context.
 * Mix into any controller to identify who is making the request.
 */
trait ResolvesActor
{
    protected function resolveActor(Request $request): ?array
    {
        $ctx = $request->attributes->get('auth_context');
        if ($ctx instanceof AuthContext && $ctx->userId !== '') {
            return [
                'id'          => $ctx->userId,
                'username'    => $ctx->username,
                'employee_id' => $ctx->employeeId,
                'name'        => $ctx->displayName(),
                'role'        => $ctx->roles[0] ?? null,
                'department'  => null,
            ];
        }

        return null;
    }
}
