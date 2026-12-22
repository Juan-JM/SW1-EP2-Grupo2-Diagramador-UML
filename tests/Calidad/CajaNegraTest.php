<?php

namespace Tests\Calidad;

use App\Livewire\DiagramEditor;
use App\Models\Diagram;
use App\Models\User;
use App\Services\DiagramService;
use Illuminate\Foundation\Testing\DatabaseMigrations;
use Illuminate\Testing\TestResponse;
use Livewire\Livewire;
use Tests\TestCase;

/** Particiones de equivalencia, valores límite, tabla de decisión y seguridad, por HTTP. */
class CajaNegraTest extends TestCase
{
    use DatabaseMigrations;
    use Registra;

    private function veredicto(TestResponse $r): string
    {
        return match (true) {
            $r->status() === 422 => 'rechazado',
            $r->status() < 400 => 'aceptado',
            default => 'error ' . $r->status(),
        };
    }

    private function dueno(): array
    {
        $u = User::factory()->create();
        $this->actingAs($u);

        return [$u, app(DiagramService::class)->create([])];
    }

    public function test_registro_de_cuenta(): void
    {
        $base = ['name' => 'Ana', 'email' => 'nueva@e2e.test', 'password' => 'clave-segura-1', 'password_confirmation' => 'clave-segura-1'];
        User::factory()->create(['email' => 'ya@e2e.test']);
        $clave = fn (string $c) => ['password' => $c, 'password_confirmation' => $c];
        $casos = [
            ['RG-01', 'Todos los campos', 'Válida', 'datos correctos', [], 'aceptado'],
            ['RG-02', 'Nombre', 'Límite inferior - 1', 'vacío', ['name' => ''], 'rechazado'],
            ['RG-03', 'Nombre', 'Límite inferior', '1 carácter', ['name' => 'A'], 'aceptado'],
            ['RG-04', 'Nombre', 'Límite superior', '255 caracteres', ['name' => str_repeat('a', 255)], 'aceptado'],
            ['RG-05', 'Nombre', 'Límite superior + 1', '256 caracteres', ['name' => str_repeat('a', 256)], 'rechazado'],
            ['RG-06', 'Correo', 'No válida: sin @', '«ana.e2e.test»', ['email' => 'ana.e2e.test'], 'rechazado'],
            ['RG-07', 'Correo', 'No válida: mayúsculas', '«Ana@E2E.test»', ['email' => 'Ana@E2E.test'], 'rechazado'],
            ['RG-08', 'Correo', 'No válida: repetido', 'correo ya registrado', ['email' => 'ya@e2e.test'], 'rechazado'],
            ['RG-09', 'Contraseña', 'Límite inferior - 1', '7 caracteres', $clave('abcd123'), 'rechazado'],
            ['RG-10', 'Contraseña', 'Límite inferior', '8 caracteres', $clave('abcd1234'), 'aceptado'],
            ['RG-11', 'Confirmación', 'No válida: distinta', 'no coincide', ['password_confirmation' => 'otra-clave-1'], 'rechazado'],
        ];
        foreach ($casos as $i => [$id, $campo, $clase, $entrada, $cambios, $esperado]) {
            auth()->logout();
            $r = $this->postJson('/register', array_merge($base, ['email' => "u$i@e2e.test"], $cambios));
            $this->caso($id, compact('campo', 'clase', 'entrada'), $esperado, $this->veredicto($r));
        }
    }

    public function test_datos_de_un_diagrama(): void
    {
        $this->dueno();
        $casos = [
            ['DG-01', 'Título', 'Límite inferior - 1', 'vacío', ['title' => ''], 'rechazado'],
            ['DG-02', 'Título', 'Límite inferior', '1 carácter', ['title' => 'A'], 'aceptado'],
            ['DG-03', 'Título', 'Límite superior', '255 caracteres', ['title' => str_repeat('t', 255)], 'aceptado'],
            ['DG-04', 'Título', 'Límite superior + 1', '256 caracteres', ['title' => str_repeat('t', 256)], 'rechazado'],
            ['DG-05', 'Descripción', 'Límite superior', '1000 caracteres', ['description' => str_repeat('d', 1000)], 'aceptado'],
            ['DG-06', 'Descripción', 'Límite superior + 1', '1001 caracteres', ['description' => str_repeat('d', 1001)], 'rechazado'],
            ['DG-07', 'Visibilidad', 'Válida', '«private»', ['visibility' => 'private'], 'aceptado'],
            ['DG-08', 'Visibilidad', 'No válida: fuera de la lista', '«secreta»', ['visibility' => 'secreta'], 'rechazado'],
        ];
        foreach ($casos as [$id, $campo, $clase, $entrada, $cambios, $esperado]) {
            $r = $this->postJson('/diagrams', array_merge(['title' => 'Ventas', 'visibility' => 'private'], $cambios));
            $this->caso($id, compact('campo', 'clase', 'entrada'), $esperado, $this->veredicto($r));
        }
    }

    public function test_invitacion_de_colaboradores(): void
    {
        [$u, $d] = $this->dueno();
        User::factory()->create(['email' => 'inv@e2e.test']);
        $casos = [
            ['IN-01', 'Correo', 'Válida: registrado', '«inv@e2e.test», editor', ['email' => 'inv@e2e.test', 'role' => 'editor'], 'aceptado', null],
            ['IN-02', 'Correo', 'No válida: ya invitado', 'el mismo correo otra vez', ['email' => 'inv@e2e.test'], 'rechazado', null],
            ['IN-03', 'Correo', 'Válida: no registrado', '«externo@e2e.test», observador', ['email' => 'externo@e2e.test', 'role' => 'viewer'], 'aceptado', null],
            ['IN-04', 'Correo', 'No válida: formato', '«externo»', ['email' => 'externo'], 'rechazado', null],
            ['IN-05', 'Rol', 'No válida: fuera de la lista', '«owner»', ['email' => 'x@e2e.test', 'role' => 'owner'], 'rechazado', null],
            ['IN-06', 'Rol', 'Válida: omitido', 'sin rol (se asume editor)', ['email' => 'y@e2e.test'], 'aceptado', null],
            ['IN-07', 'Correo', 'No válida: el propio dueño', 'correo del propietario', ['email' => $u->email], 'rechazado', null],
        ];
        foreach ($casos as [$id, $campo, $clase, $entrada, $datos, $esperado, $siFalla]) {
            $r = $this->postJson("/diagrams/{$d->getRouteKey()}/invitations", $datos);
            $this->caso($id, compact('campo', 'clase', 'entrada'), $esperado, $this->veredicto($r), $siFalla);
        }
    }

    /** Tabla de decisión de «abrir el diagrama para editarlo». */
    public function test_tabla_de_decision_de_edicion(): void
    {
        [$dueno, $d] = $this->dueno();
        $sesion = $d->activeSession() ?? app(DiagramService::class)->createCollaborativeSession($d, [], $dueno);
        $reglas = [
            ['TD-1', 'Sí', '-', '-', 'permitido', null],
            ['TD-2', 'No', 'No', '-', 'denegado', null],
            ['TD-3', 'No', 'observador', 'Sí', 'denegado', null],
            ['TD-4', 'No', 'editor', 'Sí', 'permitido', null],
        ];
        foreach ($reglas as [$id, $propietario, $rol, $conectado, $esperado, $siFalla]) {
            $u = $propietario === 'Sí' ? $dueno : User::factory()->create();
            if (in_array($rol, ['observador', 'editor'], true)) {
                $c = $sesion->addCollaborator($u, $rol === 'editor' ? 'editor' : 'viewer');
                $c->update(['status' => 'online']);
            }
            $this->caso($id, compact('propietario', 'rol', 'conectado'), $esperado, $this->abrirParaEditar($u, $d), $siFalla);
        }

        $u = User::factory()->create();
        $u = $this->invitarYAceptar($d, $dueno, 'editor');
        $this->quitar($d, $dueno, $u);
        $this->caso('TD-5', ['propietario' => 'No', 'rol' => 'editor', 'conectado' => 'Quitado por el propietario'],
            'denegado', $this->abrirParaEditar($u, $d));
    }

    /** Quien aceptó una invitación debería conservar el acceso cuando cambia la sesión. */
    public function test_el_invitado_conserva_el_acceso(): void
    {
        $cambios = [
            'TD-6' => ['El propietario inicia una sesión nueva', fn (DiagramService $s, Diagram $d, User $dueno) => $s->createCollaborativeSession($d, [], $dueno)],
            'TD-7' => ['La sesión vence (24 h) y se limpia', function (DiagramService $s) {
                $this->travel(25)->hours();
                $s->cleanupExpiredSessions();
            }],
        ];
        foreach ($cambios as $id => [$situacion, $cambiar]) {
            [$dueno, $d] = $this->dueno();
            $u = $this->invitarYAceptar($d, $dueno, 'editor');
            $cambiar(app(DiagramService::class), $d, $dueno);
            $this->caso($id, ['propietario' => 'No', 'rol' => 'editor', 'conectado' => $situacion],
                'permitido', $this->abrirParaEditar($u, $d));
            $this->assertTrue($d->activeSession()->collaborators()->where('user_id', $u->id)->where('status', 'online')->exists(),
                'al entrar vuelve a la sesión activa');
        }

        [$dueno, $d] = $this->dueno();
        $u = $this->invitarYAceptar($d, $dueno, 'editor');
        $this->quitar($d, $dueno, $u);
        app(DiagramService::class)->createCollaborativeSession($d, [], $dueno);
        $this->caso('TD-8', ['propietario' => 'No', 'rol' => 'editor', 'conectado' => 'Quitado, y luego sesión nueva'],
            'denegado', $this->abrirParaEditar($u, $d));
        $this->actingAs($u)->getJson("/diagrams/{$d->getRouteKey()}/versions")->assertForbidden();
        $this->assertFalse($d->canBeAccessedBy($u));

        [$dueno, $d] = $this->dueno();
        $u = $this->invitarYAceptar($d, $dueno, 'editor');
        $ficha = $d->activeSession()->collaborators()->where('user_id', $u->id)->first();
        $this->actingAs($dueno);
        Livewire::test(DiagramEditor::class, ['diagramId' => $d->id])->call('updateCollaboratorRole', (string) $ficha->id, false);
        app(DiagramService::class)->createCollaborativeSession($d, [], $dueno);
        $this->caso('TD-9', ['propietario' => 'No', 'rol' => 'cambiado a observador', 'conectado' => 'Sesión nueva'],
            'denegado', $this->abrirParaEditar($u, $d));
        $this->assertTrue($d->canBeAccessedBy($u), 'como observador conserva la lectura');
    }

    private function invitarYAceptar(Diagram $d, User $dueno, string $rol): User
    {
        $u = User::factory()->create();
        $servicio = app(DiagramService::class);
        $this->actingAs($u);
        $servicio->acceptInvitation($servicio->inviteCollaborator($d, $dueno, $u->email, $rol), $u);

        return $u;
    }

    /** Con el mismo método que usa el botón «quitar» de la pantalla. */
    private function quitar(Diagram $d, User $dueno, User $u): void
    {
        $ficha = $d->activeSession()->collaborators()->where('user_id', $u->id)->first();
        $this->actingAs($dueno);
        Livewire::test(DiagramEditor::class, ['diagramId' => $d->id])->call('removeCollaborator', (string) $ficha->id);
    }

    private function abrirParaEditar(User $u, Diagram $d): string
    {
        return $this->actingAs($u)->get("/diagrams/{$d->getRouteKey()}/edit")->status() === 200 ? 'permitido' : 'denegado';
    }

    public function test_seguridad(): void
    {
        [$dueno, $d] = $this->dueno();
        $ruta = "/diagrams/{$d->getRouteKey()}";
        $ajeno = User::factory()->create();
        $estado = fn (TestResponse $r) => (string) $r->status();

        auth()->logout();
        $this->caso('SG-01', ['prueba' => 'Sin autenticar', 'entrada' => 'Abrir /diagrams'], '302', $estado($this->get('/diagrams')));
        $this->caso('SG-02', ['prueba' => 'API sin token', 'entrada' => 'GET /api/mobile/diagrams'], '401', $estado($this->getJson('/api/mobile/diagrams')));

        $this->actingAs($ajeno);
        $this->caso('SG-03', ['prueba' => 'Acceso a diagrama ajeno', 'entrada' => 'Otro usuario guarda cambios'], '403',
            $estado($this->putJson($ruta, ['title' => 'Robado'])));
        $this->caso('SG-04', ['prueba' => 'Borrado de diagrama ajeno', 'entrada' => 'Otro usuario elimina'], '403', $estado($this->deleteJson($ruta)));
        $this->caso('SG-05', ['prueba' => 'Invitar a diagrama ajeno', 'entrada' => 'Otro usuario se invita'], '403',
            $estado($this->postJson("$ruta/invitations", ['email' => $ajeno->email])));
        auth()->logout();

        $r = $this->postJson('/api/mobile/login', ['email' => ['$ne' => null], 'password' => 'x', 'device_name' => 'p']);
        $this->caso('SG-06', ['prueba' => 'Inyección NoSQL', 'entrada' => 'correo = {"$ne": null}'], '422', $estado($r));

        $codigos = [];
        for ($i = 0; $i < 12; $i++) {
            $codigos[] = $this->postJson('/api/mobile/login', ['email' => $dueno->email, 'password' => 'mala', 'device_name' => 'p'])->status();
        }
        $this->caso('SG-07', ['prueba' => 'Fuerza bruta en el acceso móvil', 'entrada' => '12 contraseñas erróneas seguidas'], '429', (string) end($codigos));

        $this->actingAs($dueno);
        app(DiagramService::class)->save($d->fresh(), ['title' => '<script>alert(1)</script>']);
        $html = $this->get('/diagrams')->getContent();
        $this->caso('SG-08', ['prueba' => 'Inyección de HTML (XSS)', 'entrada' => 'Título con <script>'], 'escapado',
            str_contains($html, '<script>alert(1)</script>') ? 'sin escapar' : 'escapado');
    }
}
