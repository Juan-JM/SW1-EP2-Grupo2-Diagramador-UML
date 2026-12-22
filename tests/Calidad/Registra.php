<?php

namespace Tests\Calidad;

/** Anota en storage/app/calidad lo que cada caso obtuvo, para el informe de pruebas. */
trait Registra
{
    protected function caso(string $id, array $datos, string $esperado, string $obtenido, ?string $estadoSiFalla = null): void
    {
        $carpeta = storage_path('app/calidad');
        if (!is_dir($carpeta)) {
            mkdir($carpeta, 0777, true);
        }
        $ok = $esperado === $obtenido;
        file_put_contents("$carpeta/$id.json", json_encode(
            ['id' => $id] + $datos + ['esperado' => $esperado, 'obtenido' => $obtenido,
                'estado' => $ok ? 'Aprobada' : ($estadoSiFalla ?? 'Fallida')],
            JSON_UNESCAPED_UNICODE
        ));
        if ($estadoSiFalla === null) {
            $this->assertSame($esperado, $obtenido, "$id: " . json_encode($datos, JSON_UNESCAPED_UNICODE));
        } else {
            $this->addToAssertionCount(1);
        }
    }
}
