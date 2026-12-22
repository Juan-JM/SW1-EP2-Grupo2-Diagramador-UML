// resources/js/support/guideVoice.js
// Voz del Guía: escucha una pregunta (un turno por vez, con el botón del
// micrófono) y lee en voz alta las respuestas. Escucha con la Web Speech API
// (Chrome y Edge) y habla con la misma voz que Nova (Piper, ver LiveVoice.js),
// pero tiene su propio "silenciar".
//
// Mientras el Guía escucha o habla, se pausa el modo manos libres de Nova para
// que los dos no compitan por el micrófono ni se respondan entre ellos.

import { splitForSpeech } from '../diagram/modules-ai/ai-chat/VoiceAssistant.js';
import { aiVoice } from '../diagram/modules-ai/live/LiveVoice.js';

const MUTED_KEY = 'guide-muted';

/**
 * Se escucha de corrido y se corta recién tras una pausa larga: con el modo de
 * una sola frase de Chrome, una pausa corta para pensar cortaba la pregunta.
 */
const SILENCE_AFTER_SPEECH_MS = 2500;
const SILENCE_BEFORE_SPEECH_MS = 10000;

function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
}

function write(key, value) {
    try { localStorage.setItem(key, value); } catch { /* sin almacenamiento */ }
}

/** El controlador de voz de Nova, si estamos en el editor. */
function novaVoice() {
    return window.DiagramEditor?.instance?.aiChat?.voice || null;
}

export class GuideVoice {
    /**
     * @param {{ onState: (state: 'idle'|'listening'|'speaking', info?: {transcript?: string}) => void,
     *           onHeard: (text: string) => void,
     *           onError: (message: string) => void }} handlers
     */
    constructor({ onState, onHeard, onError }) {
        this.onState = onState;
        this.onHeard = onHeard;
        this.onError = onError;

        this.muted = read(MUTED_KEY) === '1';
        this.listening = false;
        this.speaking = false;
        this.speechTurn = 0;
        this.speakDone = null;
        this.pausedNova = false;
        this.heard = '';

        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        this.recognition = Recognition ? new Recognition() : null;

        if (this.recognition) {
            this.recognition.lang = 'es-ES';
            this.recognition.continuous = true;
            this.recognition.interimResults = true;
            this.recognition.onresult = (event) => this._onResult(event);
            this.recognition.onerror = (event) => this._onError(event);
            this.recognition.onend = () => this._onEnd();
        }
    }

    get canListen() { return !!this.recognition; }

    get canSpeak() { return !!(window.AudioContext || (window.speechSynthesis && window.SpeechSynthesisUtterance)); }

    get isMuted() { return this.muted; }

    toggleMuted() {
        this.muted = !this.muted;
        write(MUTED_KEY, this.muted ? '1' : '0');
        if (this.muted) this.stopSpeaking();
        return this.muted;
    }

    // ==================== ESCUCHAR ====================

    listen() {
        if (!this.recognition) {
            this.onError('Para hablarme necesitas Chrome o Edge. Igual puedes escribirme abajo.');
            return;
        }
        if (this.listening) return;

        this.stopSpeaking();
        this._pauseNova();
        this.heard = '';
        this.listening = true;
        this.onState('listening', { transcript: '' });
        this._armSilence(SILENCE_BEFORE_SPEECH_MS);

        try {
            this.recognition.start();
        } catch {
            // Ya estaba iniciando: el resultado llega igual.
        }
    }

    /** Termina de escuchar si no se oye nada durante ese tiempo. */
    _armSilence(ms) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = setTimeout(() => this.stopListening(), ms);
    }

    stopListening() {
        clearTimeout(this.silenceTimer);
        if (!this.listening) return;
        try { this.recognition.stop(); } catch { /* ya detenido */ }
    }

    cancelListening() {
        clearTimeout(this.silenceTimer);
        if (!this.listening) return;
        this.heard = '';
        try { this.recognition.abort(); } catch { /* ya detenido */ }
    }

    _onResult(event) {
        let interim = '';
        let final = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
            const text = event.results[i][0].transcript;
            if (event.results[i].isFinal) final += text;
            else interim += text;
        }

        if (final) this.heard = `${this.heard} ${final}`.trim();
        this.onState('listening', { transcript: `${this.heard} ${interim}`.trim() });

        // Mientras siga hablando (aunque sea un resultado parcial) se espera.
        if (final || interim) this._armSilence(SILENCE_AFTER_SPEECH_MS);
    }

    _onError(event) {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            this.onError('El navegador no me dio permiso para usar el micrófono. Puedes habilitarlo en el candado de la barra de direcciones.');
        } else if (event.error === 'network') {
            this.onError('El reconocimiento de voz del navegador necesita internet. Prueba de nuevo o escríbeme.');
        } else if (event.error === 'audio-capture') {
            this.onError('No encontré un micrófono conectado.');
        }
        // "no-speech" y "aborted": la persona no dijo nada o canceló; no es un error.
    }

    _onEnd() {
        clearTimeout(this.silenceTimer);
        this.listening = false;
        const text = this.heard.trim();
        this.heard = '';
        this.onState('idle');

        if (text) {
            this.onHeard(text);
        } else {
            this._resumeNova();
        }
    }

    // ==================== HABLAR ====================

    /** Lee el texto en voz alta. La promesa se resuelve al terminar (o al cortarse). */
    speak(text) {
        this.stopSpeaking();

        const clean = (text || '').replace(/[«»"“”]/g, '').trim();
        if (this.muted || !this.canSpeak || !clean) return Promise.resolve();

        if (!splitForSpeech(clean).length) return Promise.resolve();

        this._pauseNova();
        novaVoice()?.cancelSpeech?.();

        this.speaking = true;
        this.onState('speaking');

        const turn = ++this.speechTurn;
        return new Promise((resolve) => {
            this.speakDone = resolve;
            aiVoice.speak(clean).then(() => {
                if (turn === this.speechTurn && this.speaking) this._finishSpeaking();
            });
        });
    }

    stopSpeaking() {
        if (!this.speaking) return;
        this.speechTurn++;
        aiVoice.stop();
        window.speechSynthesis?.cancel();
        this._finishSpeaking();
    }

    _finishSpeaking() {
        this.speaking = false;
        const done = this.speakDone;
        this.speakDone = null;
        this.onState('idle');
        this._resumeNova();
        done?.();
    }

    // ==================== CONVIVENCIA CON NOVA ====================

    _pauseNova() {
        const nova = novaVoice();
        if (!this.pausedNova && nova?.isHandsFreeOn?.()) {
            nova.setHandsFree(false);
            this.pausedNova = true;
        }
    }

    _resumeNova() {
        if (!this.pausedNova || this.listening || this.speaking) return;
        this.pausedNova = false;
        novaVoice()?.setHandsFree?.(true);
    }
}
