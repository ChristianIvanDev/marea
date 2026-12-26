# Marea

Cuánta gente aguanta [Turno](https://github.com/ChristianIvanDev/turno) al mismo tiempo, qué se rompe primero y cuánto mejora al arreglarlo. Con k6 y PostgreSQL.

**En proceso:** falta la medición final.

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

## Licencia

MIT
