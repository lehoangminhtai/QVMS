<?php

namespace App\Auth;

/**
 * AuthContext — Immutable value object carrying the decoded identity
 * from the JWT. Attached to every request by IamAuthMiddleware.
 */
final class AuthContext
{
    /**
     * @param string      $userId     UUID from JWT "sub"
     * @param string      $username   From JWT "username"
     * @param string      $employeeId From JWT "employee_id"
     * @param string|null $fullname   From JWT "fullname" (null nếu IAM chưa set)
     * @param string[]    $roles      Flat array of role name strings
     */
    public function __construct(
        public readonly string  $userId,
        public readonly string  $username,
        public readonly string  $employeeId,
        public readonly ?string $fullname,
        public readonly array   $roles,
    ) {}

    /**
     * Build from the raw decoded JWT payload.
     */
    public static function fromPayload(object $payload)
    {
        $payloadArray = (array) $payload;

        $rawRoles = $payloadArray['role'] ?? $payloadArray['roles'] ?? [];

        // Normalise: [['name' => 'admin'], ...] → ['admin', ...]
        $roles = array_map(
            fn($r) => is_array($r) ? ($r['name'] ?? '') : (string) $r,
            (array) $rawRoles
        );

        $fullname = $payloadArray['fullname'] ?? null;

        return new self(
            userId:     $payloadArray['sub']         ?? '',
            username:   $payloadArray['username']    ?? '',
            employeeId: $payloadArray['employee_id'] ?? '',
            fullname:   ($fullname !== null && trim((string) $fullname) !== '') ? trim((string) $fullname) : null,
            roles:      array_values(array_filter($roles)),
        );
    }

    /**
     * Display name: fullname nếu có, fallback username.
     * Dùng cho person_name, planner, actor_name trong audit log.
     */
    public function displayName(): string
    {
        return $this->fullname ?? $this->username;
    }

    /** Returns true when the token carries the 'admin' role. */
    public function isAdmin(): bool
    {
        return $this->hasRole('admin');
    }

    /** Returns true when $role is present in this token's role list. */
    public function hasRole(string $role): bool
    {
        return in_array($role, $this->roles, true);
    }
}
