import { type Fin, type Paso, PASOS, punto } from './datos.ts';
import { dentro, Sala } from './gente.ts';

const quieto = matchMedia('(prefers-reduced-motion: reduce)');
const oscuro = matchMedia('(prefers-color-scheme: dark)');
interface Tanque { paso: Paso; lienzo: HTMLCanvasElement; sala: Sala; chispas: { x: number; t: number; fin: Fin }[]; aviso: HTMLElement }

/** Dibuja cuatro tanques con la gente que está esperando dentro de cada versión. */
export class Tanques {
  #tanques: Tanque[];
  #paso = 8;
  #ultimo = 0;
  #reloj = 0;
  #colores = new Map<string, string>();
  #cuadro = 0;
  #visible = true;
  #ritmo: number;
  pausado = quieto.matches;

  constructor(lienzos: Record<Paso, HTMLCanvasElement>, avisos: Record<Paso, HTMLElement>, ritmo: number) {
    this.#ritmo = ritmo;
    this.#tanques = PASOS.map((paso) => ({ paso, lienzo: lienzos[paso], aviso: avisos[paso], sala: new Sala(punto(paso, ritmo)), chispas: [] }));
    this.poner(ritmo);
    new ResizeObserver(() => { this.#escala(); this.#pintar(); }).observe(lienzos.original);
    new IntersectionObserver(([e]) => { this.#visible = e!.isIntersecting; this.#seguir(); }).observe(lienzos.original.closest('.tanques')!);
    document.addEventListener('visibilitychange', () => this.#seguir());
    oscuro.addEventListener('change', () => { this.#colores.clear(); this.#pintar(); });
  }

  poner(ritmo: number): void {
    this.#ritmo = ritmo;
    for (const t of this.#tanques) {
      t.sala = new Sala(punto(t.paso, ritmo));
      t.chispas = [];
    }
    this.#escala();
    // Sin movimiento, se ve de una vez cómo queda a los diez segundos.
    if (this.pausado) for (const t of this.#tanques) for (let i = 0; i < 200; i++) t.sala.avanzar((this.#reloj += 50), 50);
    this.#pintar();
    this.#seguir();
  }

  pausar(si: boolean): void {
    this.pausado = si;
    this.#seguir();
  }

  /** Todos los tanques usan el mismo tamaño de punto, para que el nivel se pueda comparar. */
  #escala(): void {
    const { clientWidth: ancho, clientHeight: alto } = this.#tanques[0]!.lienzo;
    if (!ancho) return;
    const mayor = Math.max(...this.#tanques.map((t) => dentro(punto(t.paso, this.#ritmo))));
    this.#paso = Math.min(16, Math.max(3.5, Math.sqrt((ancho * alto * 0.8) / Math.max(1, mayor))));
  }

  #seguir(): void {
    cancelAnimationFrame(this.#cuadro);
    if (this.pausado || !this.#visible || document.hidden) return;
    this.#ultimo = performance.now();
    this.#cuadro = requestAnimationFrame(this.#animar);
  }

  #animar = (ahora: number): void => {
    const dt = Math.min(100, Math.max(0, ahora - this.#ultimo));
    this.#ultimo = ahora;
    this.#reloj += dt;
    for (const t of this.#tanques) {
      for (const p of t.sala.avanzar(this.#reloj, dt)) if (t.chispas.length < 90) t.chispas.push({ x: Math.random(), t: this.#reloj, fin: p.fin });
      t.chispas = t.chispas.filter((c) => this.#reloj - c.t < 600);
    }
    this.#pintar();
    this.#cuadro = requestAnimationFrame(this.#animar);
  };

  #color(nombre: string): string {
    let c = this.#colores.get(nombre);
    if (!c) this.#colores.set(nombre, (c = getComputedStyle(document.documentElement).getPropertyValue(`--${nombre}`).trim()));
    return c;
  }

  #pintar(): void {
    for (const t of this.#tanques) {
      const { clientWidth: ancho, clientHeight: alto } = t.lienzo;
      if (!ancho) continue;
      const densidad = Math.min(2, devicePixelRatio);
      if (t.lienzo.width !== Math.round(ancho * densidad) || t.lienzo.height !== Math.round(alto * densidad)) {
        t.lienzo.width = Math.round(ancho * densidad);
        t.lienzo.height = Math.round(alto * densidad);
      }
      const g = t.lienzo.getContext('2d')!;
      g.setTransform(densidad, 0, 0, densidad, 0, 0);
      g.clearRect(0, 0, ancho, alto);
      const columnas = Math.max(1, Math.floor(ancho / this.#paso));
      const lado = ancho / columnas;
      const gente = t.sala.adentro;
      // El agua llega hasta donde llega la gente.
      const nivel = Math.min(alto, (gente.length / columnas) * lado);
      g.fillStyle = this.#color('agua');
      g.beginPath();
      g.moveTo(0, alto);
      for (let x = 0; x <= ancho + 6; x += 6) g.lineTo(x, alto - nivel - 5 - Math.sin(x / 26 + this.#reloj / 700) * 3);
      g.lineTo(ancho, alto);
      g.fill();
      const radio = Math.max(1.3, lado * 0.36);
      for (const espera of ['poco', 'medio', 'mucho'] as const) {
        g.fillStyle = this.#color(espera);
        g.beginPath();
        for (const p of gente) {
          const lleva = this.#reloj - p.llega;
          if ((lleva < 1000 ? 'poco' : lleva < 3000 ? 'medio' : 'mucho') !== espera) continue;
          const x = ((p.lugar % columnas) + 0.5) * lado;
          const y = alto - (Math.floor(p.lugar / columnas) + 0.5) * lado;
          g.moveTo(x + radio, y);
          g.arc(x, y, radio, 0, 7);
        }
        g.fill();
      }
      if (!this.pausado) for (const c of t.chispas) {
        const v = (this.#reloj - c.t) / 600;
        const y = Math.max(8, alto - nivel - 12) * (1 - v * 0.75);
        g.globalAlpha = 1 - v;
        g.strokeStyle = g.fillStyle = this.#color(c.fin === 'bien' ? 'bien' : c.fin === 'lenta' ? 'medio' : 'mucho');
        const x = 8 + c.x * (ancho - 16);
        if (c.fin !== 'sin_servicio') { g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); }
        else { g.lineWidth = 2.4; g.beginPath(); g.moveTo(x - 3.5, y - 3.5); g.lineTo(x + 3.5, y + 3.5); g.moveTo(x + 3.5, y - 3.5); g.lineTo(x - 3.5, y + 3.5); g.stroke(); }
        g.globalAlpha = 1;
      }
      const texto = gente.length.toLocaleString('es-MX');
      if (t.aviso.textContent !== texto) t.aviso.textContent = texto;
    }
  }
}
