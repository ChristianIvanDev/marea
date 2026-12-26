// Personas que entran a Turno a apartar una hora. Llegan a un ritmo fijo, aunque la API se atrase:
// en la vida real nadie espera a que el sitio se desocupe para abrirlo.
import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';

const API = __ENV.API;
const RITMO = Number(__ENV.RITMO); // personas nuevas por segundo
const FILA = Number(__ENV.FILA || 0); // de esas mismas, cuántas más van todas con la persona de moda
const SEGUNDOS = Number(__ENV.SEGUNDOS || 12);
const CALENTAR = Number(__ENV.CALENTAR || 3);
const TOPE = Number(__ENV.TOPE || 600); // personas a la vez que simula este equipo
const { recursos, servicio, dias } = JSON.parse(__ENV.DATOS);
const BIEN_MS = 1000; // más que esto por respuesta ya se siente trabado

const llegada = (rate, exec, tope, startTime, duration) => ({
  executor: 'constant-arrival-rate', rate, timeUnit: '1s', duration, startTime, exec,
  // Listas desde el principio: si k6 las crea a media carga se le escapan llegadas, y parecería culpa de la API.
  preAllocatedVUs: Math.min(tope, Math.max(20, rate * 6)), maxVUs: tope, gracefulStop: '12s',
});

export const options = {
  discardResponseBodies: false,
  // De 5 en 5 para que la página pueda repetir cómo se repartieron los tiempos, no solo el promedio.
  summaryTrendStats: ['min', ...Array.from({ length: 19 }, (_, i) => `p(${5 * (i + 1)})`), 'p(99)', 'max', 'count'],
  scenarios: {
    calentar: llegada(Math.max(5, Math.round(RITMO / 4)), 'calentar', 100, '0s', `${CALENTAR}s`),
    normal: llegada(RITMO, 'normal', TOPE, `${CALENTAR}s`, `${SEGUNDOS}s`),
    ...(FILA ? { fila: llegada(FILA, 'fila', TOPE, `${CALENTAR}s`, `${SEGUNDOS}s`) } : {}),
  },
};

const respuesta = new Trend('respuesta', true);
const persona = new Trend('persona', true);
const confirmadas = new Counter('confirmadas');
const estados = new Counter('estados');

const azar = (lista) => lista[Math.floor(Math.random() * lista.length)];

class Visita {
  constructor(grupo) {
    this.grupo = grupo;
    this.inicio = Date.now();
    this.fin = 'bien'; // bien, lenta o sin_servicio
  }

  pedir(ruta, metodo, url, cuerpo) {
    const r = http.request(metodo, `${API}${url}`, cuerpo ? JSON.stringify(cuerpo) : null, {
      headers: { 'Content-Type': 'application/json' }, timeout: '10s', tags: { ruta },
    });
    const etiquetas = { grupo: this.grupo, ruta };
    respuesta.add(r.timings.duration, etiquetas);
    estados.add(1, { grupo: this.grupo, estado: String(r.status) });
    if (r.status === 201) confirmadas.add(1);
    if (![200, 201, 409].includes(r.status)) this.fin = 'sin_servicio';
    else if (r.timings.duration > BIEN_MS && this.fin === 'bien') this.fin = 'lenta';
    return r;
  }

  horas(recurso, dia) {
    const r = this.pedir('horas', 'GET', `/recursos/${recurso}/disponibilidad?servicio_id=${servicio}&fecha=${dia}`);
    return r.status === 200 ? r.json('huecos') : null;
  }

  // Ve el catálogo, revisa tres días y aparta. Si le ganan la hora, vuelve a mirar.
  apartar(recurso, listaDias) {
    if (this.pedir('catalogo', 'GET', '/recursos').status !== 200) return null;
    let huecos = null;
    let dia;
    for (let i = 0; i < 3; i++) {
      dia = azar(listaDias);
      huecos = this.horas(recurso, dia);
      if (!huecos) return null;
    }
    for (let intento = 0; intento < 3 && huecos && huecos.length; intento++) {
      const r = this.pedir('apartar', 'POST', '/citas', {
        recurso_id: recurso, servicio_id: servicio, inicio: azar(huecos).inicio, cliente: 'Marea', contacto: 'marea@ejemplo.test',
      });
      if (r.status === 201) return r.json();
      if (r.status !== 409) return null;
      huecos = this.horas(recurso, dia);
    }
    return null;
  }

  salir() {
    persona.add(Date.now() - this.inicio, { grupo: this.grupo, fin: this.fin });
  }
}

function comun(grupo) {
  const v = new Visita(grupo);
  const cita = v.apartar(azar(recursos), dias);
  // Una de cada diez vuelve a ver su cita y una de cada veinte la cancela.
  if (cita && Math.random() < 0.1) v.pedir('ver', 'GET', `/citas/${cita.id}`);
  if (cita && Math.random() < 0.05) v.pedir('cancelar', 'POST', `/citas/${cita.id}/cancelar`);
  v.salir();
}

export const calentar = () => comun('calentar');
export const normal = () => comun('normal');

// Todas quieren a la misma persona el mismo día.
export function fila() {
  const v = new Visita('fila');
  v.apartar(1, [dias[0]]);
  v.salir();
}

export function handleSummary(datos) {
  return { [__ENV.SALIDA]: JSON.stringify(datos.metrics) };
}

// k6 solo reporta por separado las etiquetas que tienen un umbral.
options.thresholds = Object.fromEntries(
  ['normal', 'fila'].flatMap((g) => [
    [`respuesta{grupo:${g}}`, ['max>=0']],
    ...['bien', 'lenta', 'sin_servicio'].map((f) => [`persona{grupo:${g},fin:${f}}`, ['max>=0']]),
    [`dropped_iterations{scenario:${g}}`, ['count>=0']],
    ...['0', '200', '201', '409', '422', '500', '503'].map((e) => [`estados{grupo:${g},estado:${e}}`, ['count>=0']]),
    ...['catalogo', 'horas', 'apartar'].map((r) => [`respuesta{grupo:${g},ruta:${r}}`, ['max>=0']]),
  ]),
);
