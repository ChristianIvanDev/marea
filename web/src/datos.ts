import medicion from './medicion.json';

export type Fin = 'bien' | 'lenta' | 'sin_servicio';
export type Paso = 'original' | 'ligera' | 'cupo' | 'procesos';
/** `ms` trae el mínimo, los percentiles de 5 en 5 y el máximo. */
export type Reparto = Partial<Record<Fin, { personas: number; ms: number[] }>>;
export interface Punto {
  ritmo: number; bien: number; vueltas: number[]; p95: number; nucleos: { api: number; base: number };
  llegaron: number; fuera: number; fines: Reparto;
}
export interface Medicion {
  fecha: string; equipo: { sistema: string; nucleos: number; procesador: string; python: string };
  vueltas: number; segundos: number; versiones: Record<Paso, string>; corridas: number; personas: number; citas: number; empalmes: number; perdidas: number;
  pasos: Record<Paso, { ritmos: Punto[]; aguanta: number; sin_avisar: number; fila?: Punto & { fila: number; bien_fila: number } }>;
}

export const datos = medicion as unknown as Medicion;
export const PASOS: Paso[] = ['original', 'ligera', 'cupo', 'procesos'];
export const RITMOS = datos.pasos.original.ritmos.map((p) => p.ritmo);
export const NOMBRES: Record<Paso, { titulo: string; que: string }> = {
  original: { titulo: 'Como estaba', que: 'Un proceso que acepta a todos.' },
  ligera: { titulo: 'Menos trabajo', que: 'Cada petición cuesta menos procesador.' },
  cupo: { titulo: 'Avisar a tiempo', que: 'Si no cabes, te lo dice al momento.' },
  procesos: { titulo: 'Cuatro procesos', que: 'Lo mismo, repartido en cuatro.' },
};
export const punto = (paso: Paso, ritmo: number) => datos.pasos[paso].ritmos.find((p) => p.ritmo === ritmo)!;

/** El porcentaje sin decimales, sin redondear a 100 ni a 0 lo que no llega. */
export const porciento = (n: number) => `${n >= 99.95 ? 100 : n <= 0 ? 0 : Math.min(99, Math.max(1, Math.round(n)))}\u00a0%`;
export const tiempo = (ms: number) => (ms < 950 ? `${ms < 10 ? Math.max(1, Math.round(ms)) : Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
