import { expect, test } from 'vitest';
import type { Punto } from '../src/datos.ts';
import { datos, PASOS, porciento, RITMOS, tiempo } from '../src/datos.ts';
import { dentro, Sala, tiempoDe } from '../src/gente.ts';

const punto = (fines: Punto['fines'], ritmo = 100): Punto => ({ ritmo, bien: 0, vueltas: [], p95: 0, nucleos: { api: 0, base: 0 }, llegaron: 0, fuera: 0, fines });
const azar = (s = 1) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

test('los tiempos salen del reparto medido, sin pasarse de los extremos', () => {
  const ms = [10, 20, 100];
  expect([0, 0.25, 0.5, 0.75, 1].map((u) => tiempoDe(ms, u))).toEqual([10, 15, 20, 60, 100]);
});

test('la sala se llena hasta donde dice la cuenta: ritmo por tiempo', () => {
  const p = punto({ bien: { personas: 60, ms: [200, 200] }, sin_servicio: { personas: 40, ms: [50, 50] } });
  expect(dentro(p)).toBeCloseTo(100 * (0.6 * 0.2 + 0.4 * 0.05));
  const sala = new Sala(p, azar());
  let suma = 0;
  for (let t = 16; t <= 40_000; t += 16) { sala.avanzar(t, 16); if (t > 1000) suma += sala.adentro.length; }
  expect(suma / (39_000 / 16)).toBeGreaterThan(dentro(p) * 0.9);
  expect(suma / (39_000 / 16)).toBeLessThan(dentro(p) * 1.1);
  const salieron = sala.cuenta.bien + sala.cuenta.sin_servicio;
  expect(salieron + sala.adentro.length).toBeGreaterThanOrEqual(3999);
  expect(sala.cuenta.bien / salieron).toBeCloseTo(0.6, 1);
});

test('nadie comparte lugar y los lugares se reúsan', () => {
  const sala = new Sala(punto({ bien: { personas: 1, ms: [100, 900] } }), azar(7));
  let maximo = 0;
  for (let t = 16; t < 20_000; t += 16) {
    sala.avanzar(t, 16);
    const lugares = sala.adentro.map((p) => p.lugar);
    expect(new Set(lugares).size).toBe(lugares.length);
    maximo = Math.max(maximo, ...lugares);
  }
  expect(maximo).toBeLessThan(90);
});

test('la medición guardada está completa y no tiene citas encimadas ni perdidas', () => {
  expect([datos.empalmes, datos.perdidas]).toEqual([0, 0]);
  for (const paso of PASOS) {
    expect(datos.pasos[paso].ritmos.map((p) => p.ritmo)).toEqual(RITMOS);
    for (const p of datos.pasos[paso].ritmos) {
      expect(p.vueltas).toHaveLength(datos.vueltas);
      expect(Object.values(p.fines).reduce((s, f) => s + f.personas, 0) + p.fuera).toBe(p.llegaron);
      for (const { ms } of Object.values(p.fines)) expect(ms).toEqual([...ms].sort((a, b) => a - b));
    }
  }
});

test('los porcentajes no presumen de más y los tiempos se leen bien', () => {
  expect([100, 99.96, 99.6, 12.4, 0.2, 0].map(porciento)).toEqual([100, 100, 99, 12, 1, 0].map((n) => `${n}\u00a0%`));
  expect([0.4, 47.3, 949, 951, 2408].map(tiempo)).toEqual(['1 ms', '47 ms', '949 ms', '1.0 s', '2.4 s']);
});
