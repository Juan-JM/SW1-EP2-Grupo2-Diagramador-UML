<?php

namespace Tests\Feature;

use App\Models\User;
use Tests\TestCase;

class AdminAccessTest extends TestCase
{
    public function test_a_guest_is_sent_to_login(): void
    {
        $this->get('/admin/users')->assertRedirect('/login');
    }

    public function test_a_regular_user_is_forbidden(): void
    {
        $this->actingAs(User::factory()->create());

        foreach (['/admin/dashboard', '/admin/diagrams', '/admin/users'] as $path) {
            $this->get($path)->assertForbidden();
        }
        $this->post('/admin/cleanup-sessions')->assertForbidden();
    }

    public function test_an_admin_can_clean_expired_sessions(): void
    {
        $admin = User::factory()->create();
        $admin->forceFill(['is_admin' => true])->save();

        $this->actingAs($admin)->from('/dashboard')->post('/admin/cleanup-sessions')->assertRedirect('/dashboard');
    }

    public function test_admin_flag_cannot_be_mass_assigned(): void
    {
        $user = User::factory()->create();
        $user->fill(['is_admin' => true]);

        $this->assertNotTrue($user->is_admin);
    }
}
