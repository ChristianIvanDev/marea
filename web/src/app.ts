import '@fontsource-variable/sofia-sans';
import '@fontsource-variable/sofia-sans-extra-condensed';
import './estilo.css';
import { datos, NOMBRES, PASOS, type Paso, porciento, punto, RITMOS, tiempo } from './datos.ts';
import { descargo } from './descargo.ts';
import { Tanques } from './tanques.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const crear = <K extends keyof HTMLElementTagNameMap>(tipo: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...hijos: (Node | string)[]) => {
  const e = Object.assign(document.createElement(tipo), props);
  e.append(...hijos);
  return e;
};
const numero = (n: number) => n.toLocaleString('es-MX');
const { original, ligera, procesos } = datos.pasos;
const mayor = RITMOS.at(-1)!;
const tope = (n: number) => (n === mayor ? `${n} o más` : `${n}`);

// Los textos toman sus números de la medición: si se vuelve a medir, cambian solos.
$('titular').textContent = `De ${original.aguanta} a ${tope(procesos.aguanta)} personas por segundo`;

const lienzos = {} as Record<Paso, HTMLCanvasElement>;
const avisos = {} as Record<Paso, HTMLElement>;
const datosDe = {} as Record<Paso, { bien: HTMLElement; p95: HTMLElement; caja: HTMLElement }>;
for (const paso of PASOS) {
  const { titulo, que } = NOMBRES[paso];
  lienzos[paso] = crear('canvas');
  lienzos[paso].setAttribute('aria-hidden', 'true');
  avisos[paso] = crear('b');
  const bien = crear('strong');
  const p95 = crear('span');
  const caja = crear('article', { className: 'tanque' },
    crear('h2', {}, titulo), crear('p', { className: 'que' }, que),
    crear('div', { className: 'agua' }, lienzos[paso], crear('p', { className: 'dentro' }, avisos[paso], ' esperando')),
    crear('p', { className: 'bien' }, bien, ' atendidas bien'), crear('p', { className: 'p95' }, p95));
  caja.querySelector('.dentro')!.setAttribute('aria-hidden', 'true');
  datosDe[paso] = { bien, p95, caja };
  $('tanques').append(caja);
}

const filas = new Map<number, HTMLTableRowElement>();
const tabla = crear('table', {}, crear('thead', {}, crear('tr', {}, crear('th', { scope: 'col' }, 'Personas por segundo'), ...PASOS.map((p) => crear('th', { scope: 'col' }, NOMBRES[p].titulo)))));
const cuerpo = crear('tbody');
RITMOS.forEach((ritmo, i) => {
  const boton = crear('button', { type: 'button' }, String(ritmo));
  boton.setAttribute('aria-label', `Ver ${ritmo} personas por segundo`);
  const fila = crear('tr', {}, crear('th', { scope: 'row' }, boton), ...PASOS.map((p) => {
    const { bien } = punto(p, ritmo);
    return crear('td', { className: bien >= 99 ? 'alta' : bien >= 60 ? 'media' : 'baja' }, porciento(bien));
  }));
  fila.addEventListener('click', () => elegir(i));
  filas.set(ritmo, fila);
  cuerpo.append(fila);
});
tabla.append(cuerpo);
$('tabla').append(tabla);

const control = $<HTMLInputElement>('ritmo');
control.max = String(RITMOS.length - 1);
// Empieza donde más se nota la diferencia entre las cuatro. `quiebre` es donde la original ya no puede con casi nadie.
const primero = (paso: Paso) => Math.max(0, RITMOS.findIndex((r) => punto(paso, r).bien < 50));
const inicial = primero('ligera');
const quiebre = RITMOS[primero('original')]!;
const tanques = new Tanques(lienzos, avisos, RITMOS[inicial]!);

function elegir(i: number): void {
  const ritmo = RITMOS[i]!;
  control.value = String(i);
  control.setAttribute('aria-valuetext', `${ritmo} personas por segundo`);
  $('cuantas').textContent = String(ritmo);
  for (const paso of PASOS) {
    const p = punto(paso, ritmo);
    datosDe[paso].bien.textContent = porciento(p.bien);
    datosDe[paso].p95.textContent = `95 de cada 100 respuestas en ${tiempo(p.p95)} o menos`;
    datosDe[paso].caja.dataset.nivel = p.bien >= 99 ? 'alta' : p.bien >= 60 ? 'media' : 'baja';
  }
  for (const [r, fila] of filas) fila.classList.toggle('elegida', r === ritmo);
  tanques.poner(ritmo);
}
control.addEventListener('input', () => elegir(Number(control.value)));
const pausa = $<HTMLButtonElement>('pausa');
const rotular = () => { pausa.textContent = tanques.pausado ? 'Mover' : 'Pausar'; };
pausa.addEventListener('click', () => { tanques.pausar(!tanques.pausado); rotular(); });
rotular();
elegir(inicial);

const saturado = punto('original', quiebre);
$('roto').textContent = `El procesador de la API, no la base de datos. Python atiende con un solo núcleo por proceso: a ${quiebre} personas por segundo la API ocupaba el ${Math.min(100, Math.round(saturado.nucleos.api * 100))}\u00a0% del suyo, y PostgreSQL el ${Math.round(saturado.nucleos.base * 100)}\u00a0% de otro. Como aceptaba a todos, la fila crecía y todos terminaban esperando.`;
const ultimo = (paso: Paso) => porciento(punto(paso, mayor).bien);
$('arreglo').textContent = `Quitar trabajo repetido en cada petición la llevó de ${original.aguanta} a ${tope(ligera.aguanta)} por segundo. Avisar a tiempo no sube ese número, pero cambia lo que pasa después: con ${mayor} por segundo atiende bien al ${ultimo('cupo')}, y sin el aviso, al ${ultimo('ligera')}. Repartirla en cuatro procesos la llevó a ${tope(procesos.aguanta)}, y solo porque había núcleos libres: en un equipo con 2 no ayudó.`;
const f = original.fila;
$('sospecha').textContent = f
  ? `Que muchos quisieran la misma hora. Turno los forma de uno en uno, así que mandé a ${f.fila} personas por segundo con el mismo consultorio mientras llegaban otras ${f.ritmo} normales. A las normales les fue bien al ${porciento(f.bien)}: esa fila avanza tan rápido que no estorba.`
  : '';
$('nunca').textContent = `Las citas. Llegaron ${numero(datos.personas)} personas simuladas y se confirmaron ${numero(datos.citas)} citas. ${datos.empalmes === 0 ? 'Ninguna quedó encimada con otra' : `${numero(datos.empalmes)} quedaron encimadas`} y ${datos.perdidas === 0 ? 'ninguna confirmada se perdió' : `${numero(datos.perdidas)} confirmadas se perdieron`}, ni con la API trabada. Lo que sí pasó en la versión original: ${numero(original.sin_avisar)} citas se guardaron tan tarde que la persona ya no recibió la confirmación. Con los arreglos ${datos.pasos.procesos.sin_avisar + datos.pasos.cupo.sin_avisar + ligera.sin_avisar === 0 ? 'no quedó ninguna así' : 'quedaron menos'}.`;
$('metodo').textContent = `Cada persona pide el catálogo, revisa tres días y aparta una hora. Llegan a ritmo fijo durante ${datos.segundos} segundos, aunque la API se atrase, sobre una base con más de 300,000 citas. La gente (k6), la API y PostgreSQL comparten una máquina de GitHub con ${datos.equipo.nucleos} núcleos. Hice ${datos.vueltas} vueltas en máquinas distintas y aquí siempre se muestra la peor. Una versión «aguanta» un ritmo si aun en esa atendió bien al menos al 99\u00a0%.`;
descargo();
