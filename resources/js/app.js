// resources/js/app.js
import '../css/uml-editor.css';
import '../css/support-chat.css';
import '../css/nova-live.css';
import './bootstrap';

// Solo importar el editor, SIN shapes personalizadas
import * as joint from 'jointjs';
import { UMLDiagramEditor } from './diagram/editor.js';
import { icon } from './diagram/utils/uiIcons.js';
import { initSupportChat } from './support/supportChat.js';
import { confirmDialog, alertDialog } from './diagram/utils/modal.js';

window.joint = joint;

// Diálogos propios en lugar de confirm()/alert() del navegador, también para
// Blade y Livewire (onsubmit, @click). Ver diagram/utils/modal.js.
window.uiConfirm = confirmDialog;
window.uiAlert = alertDialog;

// Inicialización cuando DOM esté listo
document.addEventListener('DOMContentLoaded', function() {
    // Widget de "Soporte" (chat de preguntas frecuentes + guía visual, sin
    // IA ni backend) — independiente del editor, corre en cualquier página
    // que tenga un botón con data-support-context (dashboard, editor).
    initSupportChat();

    var container = document.getElementById('paper-container');
    if (container) {
        try {
            var editor = new UMLDiagramEditor();

            // Hacer disponible globalmente
            window.DiagramEditor = {
                instance: editor,
                debug: function() {
                    return editor.getState();
                }
            };

            window.umlEditor = editor;
            window.diagramEditor = editor;

            // Dentro de la app móvil (canal `UmlApp` del WebView).
            if (window.UmlApp && document.body.classList.contains('in-app')) {
                const notify = (message) => window.UmlApp.postMessage(JSON.stringify(message));
                // La cámara la abre la app; el botón vive acá, junto a deshacer/rehacer.
                const photoButton = () => document.getElementById('appPhotoBtn');
                const busy = (on) => {
                    const button = photoButton();
                    if (!button) return;
                    button.disabled = on;
                    button.querySelector('span').textContent = on ? 'Analizando…' : 'Importar foto';
                };
                // Hoja de la clase: una pestaña para atributos y métodos y otra
                // para las propiedades (en el teléfono no entran los dos paneles).
                const panels = () => ['properties-bottom-panel', 'properties-right-panel'].map((id) => document.getElementById(id));
                const sheet = (tab) => {
                    const [bottom, right] = panels();
                    document.body.classList.toggle('show-props', tab === 'props');
                    bottom.classList.toggle('is-collapsed', tab === 'close');
                    right.classList.toggle('is-collapsed', tab === 'close');
                };
                const syncSheet = () => {
                    const [bottom, right] = panels();
                    const props = document.body.classList.contains('show-props');
                    const open = !bottom.classList.contains('is-collapsed') || (props && !right.classList.contains('is-collapsed'));
                    document.body.classList.toggle('sheet-open', open);
                    document.querySelectorAll('[data-sheet]').forEach((tab) => {
                        tab.classList.toggle('active', tab.dataset.sheet === (props ? 'props' : 'attrs'));
                    });
                };
                const observer = new MutationObserver(syncSheet);
                [document.body, ...panels()].forEach((node) => observer.observe(node, { attributes: true, attributeFilter: ['class'] }));

                document.addEventListener('click', (event) => {
                    if (event.target.closest('#appPhotoBtn')) notify({ type: 'pickPhoto' });
                    const tab = event.target.closest('[data-sheet]');
                    if (tab) sheet(tab.dataset.sheet);
                    if (event.target.closest('#appPropsBtn')) {
                        if (document.body.classList.contains('sheet-open')) return sheet('close');
                        // Con una clase solo tocada (sin doble toque) se muestra esa.
                        const selected = editor.selectedElement;
                        if (selected?.get('umlData')?.className !== undefined) {
                            editor.propertiesPanel.show(selected);
                            sheet('attrs');
                        } else {
                            sheet('props');
                        }
                    }
                });
                window.umlImportPhoto = (base64, mime) => {
                    busy(true);
                    return editor.importPhoto(base64, mime)
                        .then((result) => notify({ type: 'import', ...result }))
                        .catch((error) => notify({ type: 'import', success: false, error: error.message }))
                        .finally(() => busy(false));
                };
                window.umlViewerFit = () => editor.zoomToFit();
                notify({ type: 'ready' });
            }

            // Función global para eliminar clases (necesaria para el botón X)
            window.deleteClass = function(elementId) {
                if (window.umlEditor && window.umlEditor.graph) {
                    const element = window.umlEditor.graph.getCell(elementId);
                    if (element) {
                        const classDiv = document.getElementById(`class-overlay-${elementId}`);
                        if (classDiv) {
                            classDiv.classList.add('removing');
                            setTimeout(() => {
                                element.remove();
                            }, 300);
                        } else {
                            element.remove();
                        }
                    }
                }
            };

            // Configurar toolbar DESPUÉS de que el editor esté listo
            setTimeout(function() {
                setupToolbar(editor);
            }, 500);

        } catch (error) {
            console.error('Error inicializando editor:', error);
        }
    }
});

// Herramientas del sidebar, agrupadas en tres bloques:
// - "select" es el modo por defecto (deshacer cualquier herramienta activa).
// - "shapes" (Clase/Interfaz) se pueden arrastrar-y-soltar directo al canvas
//   y se muestran como tarjetas cuadradas.
// - "relations" necesitan dos clics (origen y destino), así que se
//   seleccionan por clic únicamente y se listan en filas, como antes.
var SELECT_TOOL = { id: 'select', icon: 'cursor', label: 'Seleccionar' };

var SHAPE_TOOLS = [
    { id: 'class', icon: 'class', label: 'Clase' },
    { id: 'interface', icon: 'interface', label: 'Interfaz' },
    { id: 'enumeration', icon: 'enumeration', label: 'Enumeración' },
    { id: 'note', icon: 'note', label: 'Nota' },
];

var RELATION_TOOLS = [
    { id: 'association', icon: 'association', label: 'Asociación' },
    { id: 'inheritance', icon: 'inheritance', label: 'Herencia' },
    { id: 'aggregation', icon: 'aggregation', label: 'Agregación' },
    { id: 'composition', icon: 'composition', label: 'Composición' },
    { id: 'realization', icon: 'realization', label: 'Realización' },
    { id: 'dependency', icon: 'dependency', label: 'Dependencia' },
    { id: 'associationClassLink', icon: 'associationClassLink', label: 'Clase asociativa' },
];

function setupToolbar(editor) {
    var toolbarContainer = document.getElementById('js-toolbar');
    if (!toolbarContainer) {
        return;
    }

    var loadingMsg = document.getElementById('loading-toolbar');
    if (loadingMsg) {
        loadingMsg.style.display = 'none';
    }

    function isActive(toolId) {
        return editor.selectedTool === toolId ? ' active' : '';
    }

    var html = '<div class="uml-tools-panel">';

    html += '<div class="uml-tool-list">' +
        '<button type="button" class="uml-tool-btn tool-btn' + isActive(SELECT_TOOL.id) + '" data-tool="' + SELECT_TOOL.id + '" title="Seleccionar y mover (Esc vuelve a esta herramienta)">' +
        '<span class="uml-tool-icon">' + icon(SELECT_TOOL.icon) + '</span>' +
        '<span>' + SELECT_TOOL.label + '</span>' +
        '</button></div>';

    html += '<div class="uml-palette-section">';
    html += '<div class="uml-palette-heading"><span>Elementos</span><span class="uml-palette-hint">Arrastra al lienzo</span></div>';
    html += '<div class="uml-shape-grid">';
    SHAPE_TOOLS.forEach(function(tool) {
        html += '<button type="button" class="uml-shape-btn' + isActive(tool.id) + '" data-tool="' + tool.id + '" draggable="true">' +
            '<span class="uml-tool-icon">' + icon(tool.icon, { size: 22 }) + '</span>' +
            '<span>' + tool.label + '</span>' +
            '</button>';
    });
    html += '</div></div>';

    html += '<div class="uml-palette-section">';
    html += '<div class="uml-palette-heading"><span>Relaciones</span><span class="uml-palette-hint">Origen → destino</span></div>';
    html += '<div class="uml-tool-list">';
    RELATION_TOOLS.forEach(function(tool) {
        html += '<button type="button" class="uml-tool-btn tool-btn' + isActive(tool.id) + '" data-tool="' + tool.id + '">' +
            '<span class="uml-tool-icon">' + icon(tool.icon) + '</span>' +
            '<span>' + tool.label + '</span>' +
            '</button>';
    });
    html += '</div></div>';


    html += '</div>';

    toolbarContainer.innerHTML = html;

    toolbarContainer.querySelectorAll('.uml-tool-btn, .uml-shape-btn').forEach(function(btn) {
        btn.addEventListener('click', function() {
            window.selectEditorTool(btn.getAttribute('data-tool'));
        });

        if (btn.getAttribute('draggable') === 'true') {
            btn.addEventListener('dragstart', function(e) {
                e.dataTransfer.setData('text/uml-tool', btn.getAttribute('data-tool'));
                e.dataTransfer.effectAllowed = 'copy';
                btn.classList.add('is-dragging');
            });
            btn.addEventListener('dragend', function() {
                btn.classList.remove('is-dragging');
            });
        }
    });
}

// Función global para seleccionar herramienta (usada por el toolbar y por
// el editor mismo cuando cambia de herramienta programáticamente).
window.selectEditorTool = function(tool) {
    if (window.DiagramEditor && window.DiagramEditor.instance) {
        window.DiagramEditor.instance.selectTool(tool);
    } else {
        console.error('Editor no disponible');
    }
};
