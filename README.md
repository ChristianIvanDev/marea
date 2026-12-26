# Marea

Cuánta gente aguanta [Turno](https://github.com/ChristianIvanDev/turno) al mismo tiempo, qué se rompe primero y cuánto mejora al arreglarlo. Con k6 y PostgreSQL.

[Míralo en la página](https://christianivandev.github.io/marea/): subes el ritmo al que llega la gente y ves qué versión se llena.

![Cuatro tanques con la gente que espera en cada versión; el de la original va mucho más lleno](docs/demo.png)

## Resultado

De cada cien personas, a cuántas les fue bien: ninguna respuesta tardó más de un segundo ni falló. Es la peor de tres vueltas, cada una en una máquina distinta de GitHub con 4 núcleos.

| Personas por segundo | Como estaba | Menos trabajo | Avisar a tiempo | Cuatro procesos |
| ---: | ---: | ---: | ---: | ---: |
| 80 | 100 | 100 | 100 | 100 |
| 100 | 69 | 100 | 100 | 100 |
| 130 | 11 | 85 | 92 | 100 |
| 160 | 4 | 38 | 86 | 100 |
| 200 | 3 | 11 | 64 | 96 |
| 300 | 1 | 1 | 35 | 68 |

- **Lo primero que se rompe es el procesador de la API, no PostgreSQL.** Cada proceso de Python aprovecha un núcleo. Al llenarse, la fila crece y casi todos esperan demasiado.
- **Menos trabajo.** Cabeceras puestas sin `@app.middleware("http")`, conexiones en `autocommit`, `httptools` y sin registro de cada petición.
- **Avisar a tiempo.** Un tope de peticiones en curso contesta 503 al momento. No sube el máximo, pero quien sí cabe es atendido bien.
- **Cuatro procesos** solo ayudan si hay núcleos libres. En una medición previa con 2 núcleos no mejoraron nada ([`resultados/previa-2-nucleos`](resultados/previa-2-nucleos)).
- **Mucha gente sobre el mismo consultorio** era mi primera sospecha y no resultó un problema.

En 132 corridas llegaron 255,694 personas simuladas. Ninguna cita quedó encimada y ninguna confirmada se perdió. En la versión original, 1,256 se guardaron tan tarde que la persona ya no recibió la confirmación.

Todo está en [`resultados/`](resultados), y el porqué de cada elección, en [DECISIONES.md](DECISIONES.md).

## Correrlo

Necesita Python 3.12, Go y PostgreSQL 14 o posterior, y una copia de Turno en la carpeta de al lado.

```sh
pip install -e . -r ../turno/requirements.txt
mkdir -p .datos && (cd carga && go build -o ../.datos/k6 go.k6.io/k6/v2)   # en Windows, k6.exe
export MAREA_DSN="host=127.0.0.1 port=5432 user=postgres password=postgres"
python -m marea medir --salida resultados/1.json --ritmos 20 60 100
python -m marea juntar resultados/*.json
```

`medir` crea y borra las bases `marea_base` y `marea_corrida` en ese servidor. No toca las demás.

En Windows, sin instalar PostgreSQL: `cd web && npm ci --ignore-scripts && cd .. && ./postgres-local.sh start`, desde Git Bash.

Las vueltas publicadas salen de [`medir.yml`](.github/workflows/medir.yml), que se corre a mano en GitHub y tarda cerca de media hora.

## Límites

- Los números son de esas máquinas. En otro equipo cambian, y k6 comparte procesador con la API y la base.
- Cada corrida dura 15 segundos: no mide lo que pasa después de horas.
- La gente es simulada: hace siempre el mismo recorrido y no reintenta.

Se ofrece sin garantía. Mide tu propio sistema antes de decidir cuánta gente aguanta.

## Licencia

MIT
