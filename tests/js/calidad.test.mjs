// Caja blanca del generador SQL: un caso por camino independiente. Escribe los resultados para el informe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SimpleSQLGenerator } from '../../resources/js/diagram/utils/simpleSQLGenerator.js';

const g = new SimpleSQLGenerator({});
const CARPETA = new URL('../../storage/app/calidad/', import.meta.url);

function caso(id, camino, entrada, esperado, obtenido, estadoSiFalla = null) {
    const ok = esperado === obtenido;
    mkdirSync(CARPETA, { recursive: true });
    writeFileSync(new URL(`${id}.json`, CARPETA), JSON.stringify(
        { id, camino, entrada, esperado, obtenido, estado: ok ? 'Aprobada' : (estadoSiFalla ?? 'Fallida') }));
    if (!estadoSiFalla) assert.equal(obtenido, esperado, id);
}

const callado = (fn) => {
    const { log, warn } = console;
    console.log = console.warn = () => {};
    try { return fn(); } finally { console.log = log; console.warn = warn; }
};

const A = { id: 'a', className: 'Pedido', tableName: 'pedidos' };
const B = { id: 'b', className: 'Cliente', tableName: 'clientes' };

function fk(tipo, origen, destino, { clases = [A, B], reflexiva = false } = {}) {
    const rel = { type: tipo, sourceId: 'a', targetId: reflexiva ? 'a' : 'b', sourceMultiplicity: origen, targetMultiplicity: destino };
    const r = callado(() => g.analyzeForeignKeyRelationship(rel, clases));
    return r ? `${r.childTable}.${r.foreignKeyColumn} ${r.nullable ? 'NULL' : 'NOT NULL'} ${r.onDelete}` : 'sin clave foránea';
}

test('analyzeForeignKeyRelationship: caminos', () => {
    caso('CB3-1', '1-2-F', 'Relación de dependencia', 'sin clave foránea', fk('dependency', '1', '*'));
    caso('CB3-2', '1-3-F', 'Una de las clases no existe', 'sin clave foránea', fk('association', '1', '*', { clases: [A] }));
    caso('CB3-3', '1-3-4-8-10', 'Pedido (*) a Cliente (1)', 'pedidos.cliente_id NOT NULL RESTRICT', fk('association', '*', '1'));
    caso('CB3-4', '1-3-4-5-8-10', 'Pedido (1) a Cliente (*)', 'clientes.pedido_id NOT NULL RESTRICT', fk('association', '1', '*'));
    caso('CB3-5', '1-3-4-5-6-8-10', 'Uno a uno', 'pedidos.cliente_id NULL SET NULL', fk('association', '1', '1'));
    caso('CB3-6', '1-3-4-5-6-7-F', 'Muchos a muchos', 'sin clave foránea', fk('association', '*', '*'));
    caso('CB3-7', '1-3-4-8-10', 'Origen «*» y destino sin multiplicidad', 'pedidos.cliente_id NOT NULL RESTRICT',
        fk('association', '*', ''));
    caso('CB3-8', '1-3-4-8-9-10', 'Relación recursiva muchos a uno', 'pedidos.pedido_id NULL SET NULL',
        fk('association', '*', '1', { reflexiva: true }));
    caso('CB3-9', '1-3-4-5-6-7-F', 'Origen «*» y destino «1..*»', 'sin clave foránea', fk('association', '*', '1..*'));
});

test('parseAttributeForSQL: caminos', () => {
    const col = (texto) => {
        const c = g.parseAttributeForSQL(texto);
        return c ? `${c.name} ${c.type} ${c.nullable ? 'NULL' : 'NOT NULL'}` : 'ninguna columna';
    };
    caso('CB4-1', '1-3-F', 'Texto vacío', 'ninguna columna', col(''));
    caso('CB4-2', '1-2-3-4-5-F', '«+ : int» (sin nombre)', 'ninguna columna', col('+ : int'));
    caso('CB4-3', '1-2-3-4-5-6-7', '«- edad: int» (privado con tipo)', 'edad INTEGER NOT NULL', col('- edad: int'));
    caso('CB4-4', '1-2-3-4-5-6-8', '«+ nombre: String» (público)', 'nombre VARCHAR(255) NULL', col('+ nombre: String'));
    caso('CB4-5', '1-3-4-5-6-8 (sin visibilidad)', '«nombre: String»', 'nombre VARCHAR(255) NULL', col('nombre: String'));
    caso('CB4-6', '1-2-3-4-5-6-8 (sin tipo)', '«+ apodo»', 'apodo VARCHAR(255) NULL', col('+ apodo'));
});
