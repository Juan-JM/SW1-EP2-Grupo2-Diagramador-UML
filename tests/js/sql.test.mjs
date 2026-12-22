// El script SQL no debe repetir columnas (PostgreSQL lo rechazaría).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SimpleSQLGenerator } from '../../resources/js/diagram/utils/simpleSQLGenerator.js';

const generator = new SimpleSQLGenerator({});
const clase = (id, className, attributes) => ({ id, className, tableName: generator.classNameToTableName(className), attributes });

function script(classes, relationships = []) {
    const log = console.log;
    console.log = () => {};
    try {
        return generator.buildSQLScript(classes, relationships);
    } finally {
        console.log = log;
    }
}

const columnas = (sql, tabla) => {
    const cuerpo = sql.split(`CREATE TABLE ${tabla} (`)[1].split('\n);')[0];
    const creadas = cuerpo.split('\n').map((l) => l.trim().split(' ')[0]).filter(Boolean);
    const agregadas = [...sql.matchAll(new RegExp(`ALTER TABLE ${tabla}\\s+ADD COLUMN ([^;]+);`, 'g'))]
        .flatMap((m) => m[1].split(/,\s*ADD COLUMN /).map((c) => c.split(' ')[0]));
    return [...creadas, ...agregadas];
};

const relacion = (source, target) => ({
    id: 'r1', type: 'association', sourceId: source.id, targetId: target.id,
    sourceClass: source.className, targetClass: target.className,
    sourceTable: source.tableName, targetTable: target.tableName,
    sourceMultiplicity: '1', targetMultiplicity: '*',
});

test('un atributo id propio no duplica la clave primaria', () => {
    const sql = script([clase('a', 'Usuario', ['- id: String', '+ nombre: String', '+ createdAt: Date'])]);
    assert.deepEqual(columnas(sql, 'usuarios'), ['id', 'nombre', 'created_at', 'updated_at']);
});

test('un atributo que nombra la clave foránea no la duplica', () => {
    const usuario = clase('a', 'Usuario', ['+ id: int']);
    const pedido = clase('b', 'Pedido', ['+ id: int', '+ usuarioId: int', '+ total: double']);
    const sql = script([usuario, pedido], [relacion(usuario, pedido)]);
    assert.deepEqual(columnas(sql, 'pedidos').sort(), ['created_at', 'id', 'total', 'updated_at', 'usuario_id']);
});

test('sin relación, el atributo usuarioId se conserva', () => {
    const sql = script([clase('b', 'Pedido', ['+ usuarioId: int'])]);
    assert.ok(columnas(sql, 'pedidos').includes('usuario_id'));
});
