<?php

namespace Tests\Feature;

use Tests\TestCase;

/**
 * Đường vào của mọi API: QueryRouteMiddleware → DispatchMiddleware.
 *
 * Đây là hàng rào bảo mật đầu tiên — có test để không ai "tiện tay" nới
 * allowlist thành mở toang.
 */
class PipelineTest extends TestCase
{
    public function test_missing_routing_params_returns_400(): void
    {
        $this->get('/')->assertStatus(400);
    }

    public function test_only_one_routing_param_returns_400(): void
    {
        $this->get('/?c=Ping')->assertStatus(400);
    }

    public function test_unknown_controller_is_blocked_by_allowlist(): void
    {
        $this->get('/?c=Nope&m=index')
            ->assertStatus(403)
            ->assertJsonPath('error', 'Forbidden');
    }

    public function test_method_outside_allowlist_is_blocked(): void
    {
        // Ping có trong allowlist nhưng 'destroy' thì không
        $this->get('/?c=Ping&m=destroy')
            ->assertStatus(403)
            ->assertJsonPath('error', 'Forbidden');
    }

    public function test_magic_methods_are_blocked(): void
    {
        $this->get('/?c=Ping&m=__construct')
            ->assertStatus(403)
            ->assertJsonPath('error', 'Forbidden');
    }

    public function test_allowlisted_endpoint_is_dispatched(): void
    {
        $this->getJson('/?c=Ping&m=index')
            ->assertStatus(200)
            ->assertJsonPath('success', true);
    }

    public function test_devtools_are_blocked_when_the_kill_switch_is_off(): void
    {
        config(['devtools.enabled' => false]);

        $this->getJson('/?c=Db&m=tables')->assertStatus(403);
        $this->getJson('/?c=Check&m=tree')->assertStatus(403);
    }
}
