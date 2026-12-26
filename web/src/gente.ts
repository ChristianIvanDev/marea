import type { Fin, Punto } from './datos.ts';

export interface Persona { llega: number; sale: number; fin: Fin; lugar: number }

/** Un tiempo sacado del reparto medido: `u` entre 0 y 1 dice en qué parte del reparto cae. */
export function tiempoDe(ms: number[], u: number): number {
  const x = u * (ms.length - 1);
  const i = Math.min(ms.length - 2, Math.floor(x));
  return ms[i]! + (ms[i + 1]! - ms[i]!) * (x - i);
}

/** Cuántas personas hay dentro, en promedio, cuando el ritmo ya se estabilizó: las que llegan por lo que tarda cada una. */
export function dentro(p: Punto): number {
  let suma = 0;
  let personas = 0;
  for (const { personas: n, ms } of Object.values(p.fines)) {
    suma += n * (ms.slice(1).reduce((s, x, i) => s + (x + ms[i]!) / 2, 0) / (ms.length - 1));
    personas += n;
  }
  return personas ? (p.ritmo * suma) / personas / 1000 : 0;
}

/** La gente dentro de una versión. Llega al ritmo medido y cada quien tarda lo que tardó alguien en la medición. */
export class Sala {
  adentro: Persona[] = [];
  cuenta: Record<Fin, number> = { bien: 0, lenta: 0, sin_servicio: 0 };
  #libres: number[] = [];
  #siguiente = 0;
  #debe = 0;
  #punto: Punto;
  #azar: () => number;

  constructor(punto: Punto, azar: () => number = Math.random) {
    this.#punto = punto;
    this.#azar = azar;
  }

  /** Avanza hasta `ahora` y devuelve a quienes salieron en este paso. */
  avanzar(ahora: number, pasaron: number): Persona[] {
    this.#debe += (this.#punto.ritmo * pasaron) / 1000;
    for (; this.#debe >= 1; this.#debe--) this.#entra(ahora - this.#azar() * pasaron);
    const salen = this.adentro.filter((p) => p.sale <= ahora);
    if (salen.length) this.adentro = this.adentro.filter((p) => p.sale > ahora);
    for (const p of salen) {
      this.cuenta[p.fin]++;
      this.#libres.push(p.lugar);
    }
    // Se ocupan primero los lugares de abajo, como el agua.
    if (salen.length) this.#libres.sort((a, b) => b - a);
    return salen;
  }

  #entra(llega: number): void {
    const fines = Object.entries(this.#punto.fines) as [Fin, { personas: number; ms: number[] }][];
    let r = this.#azar() * fines.reduce((s, [, f]) => s + f.personas, 0);
    const [fin, { ms }] = fines.find(([, f]) => (r -= f.personas) < 0) ?? fines.at(-1)!;
    this.adentro.push({ llega, sale: llega + tiempoDe(ms, this.#azar()), fin, lugar: this.#libres.pop() ?? this.#siguiente++ });
  }
}
