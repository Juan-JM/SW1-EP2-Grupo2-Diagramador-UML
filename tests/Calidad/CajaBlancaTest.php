<?php

namespace Tests\Calidad;

use App\Http\Controllers\ElementLockController;
use App\Models\Diagram;
use App\Models\User;
use App\Services\DiagramService;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use ReflectionMethod;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

/** Un caso por cada camino independiente de los grafos de flujo. */
class CajaBlancaTest extends TestCase
{
    use DatabaseMigrations;
    use Registra;

    private function escenario(): array
    {
        $dueno = User::factory()->create();
        $otro = User::factory()->create();
        $this->actingAs($dueno);
        $diagrama = app(DiagramService::class)->create([]);

        return [$dueno, $otro, $diagrama];
    }

    private function puede(Diagram $d, User $u): string
    {
        return $d->fresh()->canBeEditedBy($u) ? 'true' : 'false';
    }

    private function sesion(Diagram $d, User $dueno)
    {
        return $d->activeSession() ?? app(DiagramService::class)->createCollaborativeSession($d, [], $dueno);
    }

    public function test_can_be_edited_by(): void
    {
        [$dueno, $otro, $d] = $this->escenario();
        $this->caso('CB1-1', ['camino' => '1-2-T', 'entrada' => 'El usuario es el propietario'], 'true', $this->puede($d, $dueno));

        $d->sessions()->get()->each->delete();
        $this->caso('CB1-2', ['camino' => '1-3-4-6-F', 'entrada' => 'No propietario, sin sesión ni invitación'], 'false', $this->puede($d, $otro));

        $c = $this->sesion($d, $dueno)->addCollaborator($otro, 'viewer');
        $c->update(['status' => 'online']);
        $this->caso('CB1-3', ['camino' => '1-3-4-5-F', 'entrada' => 'Colaborador conectado con rol observador'], 'false', $this->puede($d, $otro));

        $c->update(['role' => 'editor']);
        $this->caso('CB1-4', ['camino' => '1-3-4-5-T', 'entrada' => 'Colaborador conectado con rol editor'], 'true', $this->puede($d, $otro));

        $c->delete();
        $d->invitations()->create(['inviter_id' => $dueno->id, 'invitee_email' => $otro->email,
            'invitee_user_id' => $otro->id, 'role' => 'editor', 'status' => 'accepted']);
        $this->caso('CB1-5', ['camino' => '1-3-4-6-T', 'entrada' => 'Invitación de editor aceptada y sin conexión'], 'true', $this->puede($d, $otro));
    }

    public function test_collaborator_for(): void
    {
        [$dueno, $otro, $d] = $this->escenario();
        $s = $this->sesion($d, $dueno);
        $metodo = new ReflectionMethod(ElementLockController::class, 'collaboratorFor');
        $buscar = function () use ($metodo, $s) {
            try {
                return 'colaborador ' . $metodo->invoke(app(ElementLockController::class), $s->fresh())->role;
            } catch (HttpException $e) {
                return 'error ' . $e->getStatusCode();
            }
        };

        $s->collaborators()->where('user_id', $dueno->id)->delete();
        $this->caso('CB2-2', ['camino' => '1-2-3-4-5-7', 'entrada' => 'El dueño sin fila de colaborador'], 'colaborador owner', $buscar());

        $this->caso('CB2-1', ['camino' => '1-2-5-7', 'entrada' => 'El usuario ya tiene fila de colaborador'], 'colaborador owner', $buscar());

        $this->actingAs($otro);
        $this->caso('CB2-3', ['camino' => '1-2-3-5-6', 'entrada' => 'Usuario ajeno sin fila de colaborador'], 'error 403', $buscar());
    }
}
