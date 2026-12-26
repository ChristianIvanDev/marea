"""Levanta una versión de Turno, le manda gente con k6 y guarda lo que pasó."""

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

import psutil
import psycopg
from psycopg.conninfo import make_conninfo

RAIZ = Path(__file__).resolve().parent.parent
LOCAL = RAIZ / ".datos"
SERVIDOR = os.environ.get("MAREA_DSN", "host=127.0.0.1 port=5473 user=postgres")
TURNO = Path(os.environ.get("MAREA_TURNO", RAIZ.parent / "turno"))
K6 = os.environ.get("MAREA_K6", str(LOCAL / ("k6.exe" if os.name == "nt" else "k6")))
PUERTO = 8123
BASE = "marea_base"
RECURSOS = 200
# Con MAREA_SUAVE=1 cede el procesador a lo demás que esté abierto. Sirve para comparar gastos, no para buscar el tope.
SUAVE = {"creationflags": subprocess.BELOW_NORMAL_PRIORITY_CLASS} if os.environ.get("MAREA_SUAVE") and os.name == "nt" else {}

EMPALMES = """
SELECT count(*) FROM ocupaciones a JOIN ocupaciones b
  ON a.recurso_id = b.recurso_id AND a.id < b.id AND a.apartado && b.apartado
WHERE a.estado = 'activa' AND b.estado = 'activa'
"""

# 200 consultorios abiertos de lunes a sábado, con cuatro meses de historia y un tercio de los próximos 60 días lleno.
SEMILLA = f"""
INSERT INTO servicios (nombre, duracion_min) VALUES ('Consulta', 30);
INSERT INTO recursos (nombre) SELECT 'Consultorio ' || g FROM generate_series(1, {RECURSOS}) g;
INSERT INTO recurso_servicio SELECT id, 1 FROM recursos;
INSERT INTO horarios (recurso_id, dia, abre, cierra) SELECT r.id, d, '09:00', '18:00' FROM recursos r, generate_series(1, 6) d;
INSERT INTO ocupaciones (tipo, recurso_id, servicio_id, inicio, fin, apartado, cliente, contacto)
SELECT 'cita', r.id, 1, i, i + interval '30 min', tstzrange(i, i + interval '30 min'), 'Anterior', 'anterior@ejemplo.test'
FROM recursos r, generate_series(-120, 60) d, generate_series(0, 17) h,
  LATERAL (SELECT ((current_date + d) + time '09:00' + h * interval '30 min') AT TIME ZONE r.zona AS i) x
WHERE extract(isodow FROM current_date + d) < 7
  AND (r.id > 1 OR d < 0)
  AND abs(hashtext(r.id || ':' || d || ':' || h)) % 100 < CASE WHEN d < 0 THEN 80 ELSE 33 END;
"""


def codigo(ref: str) -> Path:
    """Los archivos de Turno en esa versión, sacados de Git sin tocar su carpeta."""
    if (Path(ref) / "turno" / "api.py").exists():
        return Path(ref)
    sha = subprocess.check_output(["git", "-C", TURNO, "rev-parse", "--short", ref], text=True).strip()
    destino = LOCAL / "versiones" / sha
    if not destino.exists():
        destino.mkdir(parents=True)
        tar = subprocess.run(["git", "-C", TURNO, "archive", sha], check=True, capture_output=True).stdout
        subprocess.run(["tar", "-x", "-C", destino.as_posix() if os.name != "nt" else str(destino)], input=tar, check=True)
    return destino


def migrar(carpeta: Path, url: str) -> None:
    subprocess.run([sys.executable, "-m", "turno.migrar"], cwd=carpeta, env={**os.environ, "DATABASE_URL": url}, check=True, stdout=subprocess.DEVNULL)


def preparar(ref: str) -> None:
    """La base de la que parten todas las corridas."""
    with psycopg.connect(SERVIDOR, autocommit=True) as con:
        con.execute(f"DROP DATABASE IF EXISTS {BASE} WITH (FORCE)")
        con.execute(f"CREATE DATABASE {BASE}")
    url = make_conninfo(SERVIDOR, dbname=BASE)
    migrar(codigo(ref), url)
    with psycopg.connect(url, autocommit=True) as con:
        con.execute(SEMILLA)
        con.execute("VACUUM ANALYZE")
        print("citas en la base:", con.execute("SELECT count(*) FROM ocupaciones").fetchone()[0])


class Vigia(threading.Thread):
    """Anota quién ocupa el procesador y a qué esperan las conexiones mientras dura la carga."""

    def __init__(self, api: int, url: str):
        super().__init__(daemon=True)
        self.api, self.url = api, url
        self.fin = threading.Event()
        self.cpu: list[dict] = []
        self.esperas: Counter = Counter()
        self.vistas = 0

    @staticmethod
    def _gasto(procesos) -> float:
        total = 0.0
        for p in procesos:
            try:
                t = p.cpu_times()
                total += t.user + t.system
            except psutil.Error:
                pass
        return total

    def _foto(self) -> dict:
        api = psutil.Process(self.api)
        base = [p for p in psutil.process_iter(["name"]) if (p.info["name"] or "").startswith("postgres")]
        k6 = [p for p in psutil.process_iter(["name"]) if (p.info["name"] or "").startswith("k6")]
        return {
            "t": time.monotonic(),
            "api": self._gasto([api, *api.children(recursive=True)]),
            "base": self._gasto(base),
            "k6": self._gasto(k6),
        }

    def run(self) -> None:
        psutil.cpu_percent()
        with psycopg.connect(self.url, autocommit=True) as con:
            inicial = self._foto()
            k6 = 0.0
            while not self.fin.wait(0.25):
                self.vistas += 1
                if self.vistas % 4 == 0:
                    k6 = max(k6, self._foto()["k6"])
                for tipo, n in con.execute(
                    """SELECT coalesce(wait_event_type, 'Trabajando'), count(*) FROM pg_stat_activity
                       WHERE datname = current_database() AND pid <> pg_backend_pid() AND state <> 'idle' GROUP BY 1"""
                ):
                    self.esperas[tipo] += n
            final = {**self._foto(), "k6": k6}
            inicial["k6"] = 0.0
        dt = final["t"] - inicial["t"]
        self.nucleos = {k: round((final[k] - inicial[k]) / dt, 2) for k in ("api", "base", "k6")}
        self.nucleos["equipo"] = round(psutil.cpu_percent() / 100 * psutil.cpu_count(), 2)


def _esperar(proceso) -> None:
    for _ in range(150):
        if proceso.poll() is not None:
            raise RuntimeError("La API no arrancó: mira .datos/api.log")
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{PUERTO}/salud", timeout=2)
            return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError("La API no contestó.")


def _matar(pid: int) -> None:
    padre = psutil.Process(pid)
    todos = [*padre.children(recursive=True), padre]
    for p in todos:
        try:
            p.kill()
        except psutil.Error:
            pass
    psutil.wait_procs(todos, 10)


def dias_abiertos(n: int = 45) -> list[str]:
    return [str(d) for i in range(2, n) if (d := date.today() + timedelta(days=i)).isoweekday() < 7]


def corrida(ref: str, ritmo: int, *, fila: int = 0, procesos: int = 1, segundos: int = 12, opciones: tuple[str, ...] = (), entorno: dict | None = None, tope: int = 2000) -> dict:
    carpeta = codigo(ref)
    nombre = "marea_corrida"
    with psycopg.connect(SERVIDOR, autocommit=True) as con:
        con.execute(f"DROP DATABASE IF EXISTS {nombre} WITH (FORCE)")
        con.execute(f"CREATE DATABASE {nombre} TEMPLATE {BASE}")
        con.execute("CHECKPOINT")
    url = make_conninfo(SERVIDOR, dbname=nombre)
    migrar(carpeta, url)
    env = {**os.environ, "DATABASE_URL": url, "CLAVE_ADMIN": "solo-para-medir-en-local-123", "LIMITE_POR_MINUTO": "1000000000", **(entorno or {})}
    orden = [sys.executable, "-m", "uvicorn", "--factory", "turno.api:crear", "--port", str(PUERTO), "--no-server-header"]
    orden += opciones
    if procesos > 1:
        orden += ["--workers", str(procesos)]
    with open(LOCAL / "api.log", "w", encoding="utf-8") as registro, tempfile.TemporaryDirectory(dir=LOCAL) as tmp:
        api = subprocess.Popen(orden, cwd=carpeta, env=env, stdout=registro, stderr=registro, **SUAVE)
        try:
            _esperar(api)
            vigia = Vigia(api.pid, url)
            vigia.start()
            salida = Path(tmp) / "k6.json"
            datos = {"recursos": list(range(2, RECURSOS + 1)), "servicio": 1, "dias": dias_abiertos()}
            k6 = subprocess.run(
                [K6, "run", "--quiet", "--no-usage-report", "--log-output=none", str(RAIZ / "carga" / "personas.js")],
                env={
                    **os.environ,
                    "API": f"http://127.0.0.1:{PUERTO}",
                    "RITMO": str(ritmo),
                    "FILA": str(fila),
                    "SEGUNDOS": str(segundos),
                    "TOPE": str(tope),
                    "DATOS": json.dumps(datos),
                    "SALIDA": str(salida),
                },
                capture_output=True,
                text=True,
                encoding="utf-8",
                **SUAVE,
            )
            vigia.fin.set()
            vigia.join()
            if not salida.exists():
                raise RuntimeError(k6.stderr or k6.stdout)
            m = json.loads(salida.read_text(encoding="utf-8"))
        finally:
            _matar(api.pid)
    with psycopg.connect(url) as con:
        empalmes = con.execute(EMPALMES).fetchone()[0]
        guardadas = con.execute("SELECT count(*) FROM ocupaciones WHERE cliente = 'Marea'").fetchone()[0]
    return {
        "version": carpeta.name,
        "ritmo": ritmo,
        "fila": fila,
        "procesos": procesos,
        "segundos": segundos,
        "normal": _grupo(m, "normal", ritmo * segundos),
        **({"en_fila": _grupo(m, "fila", fila * segundos)} if fila else {}),
        "empalmes": empalmes,
        "confirmadas": int(_valor(m, "confirmadas", "count")),
        "guardadas": guardadas,
        "nucleos": vigia.nucleos,
        "esperas": {k: round(v / max(1, vigia.vistas), 1) for k, v in vigia.esperas.most_common()},
    }


def _valor(m: dict, clave: str, campo: str) -> float:
    return m.get(clave, {}).get("values", {}).get(campo) or 0


CORTES = ["min", *(f"p({n})" for n in range(5, 100, 5)), "max"]
FINES = ("bien", "lenta", "sin_servicio")


def _tiempos(m: dict, clave: str) -> dict:
    return {n: round(_valor(m, clave, c), 1) for n, c in (("p50", "p(50)"), ("p95", "p(95)"), ("p99", "p(99)"), ("max", "max"))}


def _grupo(m: dict, g: str, llegaron: int) -> dict:
    """Cómo le fue a un grupo de personas. Quien no alcanzó a entrar, o seguía esperando al final, también cuenta."""
    fines = {}
    for f in FINES:
        clave = f"persona{{grupo:{g},fin:{f}}}"
        if n := int(_valor(m, clave, "count")):
            fines[f] = {"personas": n, "ms": [round(_valor(m, clave, c)) for c in CORTES]}
    fuera = int(_valor(m, f"dropped_iterations{{scenario:{g}}}", "count"))
    contadas = sum(f["personas"] for f in fines.values()) + fuera
    llegaron = max(llegaron, contadas)  # quienes seguían esperando al cortar no salen en las cuentas de k6
    return {
        "llegaron": llegaron,
        "porcentaje_bien": round(100 * fines.get("bien", {}).get("personas", 0) / max(1, llegaron), 2),
        "fines": fines,
        "no_cupieron": fuera,
        "sin_terminar": llegaron - contadas,
        "respuesta": _tiempos(m, f"respuesta{{grupo:{g}}}"),
        "rutas": {r: _tiempos(m, f"respuesta{{grupo:{g},ruta:{r}}}") for r in ("catalogo", "horas", "apartar")},
        "estados": {e: int(v) for e in ("0", "200", "201", "409", "422", "500", "503") if (v := _valor(m, f"estados{{grupo:{g},estado:{e}}}", "count"))},
    }


def resumen(r: dict) -> str:
    n = r["normal"]
    t = n["respuesta"]
    renglones = [
        f"{r['version']} x{r['procesos']} {r['ritmo']:>4}/s  bien {n['porcentaje_bien']:>6}%  p50 {t['p50']:>7}  p95 {t['p95']:>8}  max {t['max']:>8}"
        f"  {n['estados']} fuera {n['no_cupieron']}"
    ]
    if r["fila"]:
        f = r["en_fila"]
        renglones.append(f"fila {r['fila']}/s bien {f['porcentaje_bien']}%  p95 {f['respuesta']['p95']}  {f['estados']} fuera {f['no_cupieron']}")
    peticiones = max(1, sum(sum(r[g]["estados"].values()) for g in ("normal", "en_fila") if g in r))
    gasto = {k: round(1000 * r["nucleos"][k] * r["segundos"] / peticiones, 2) for k in ("api", "base")}
    renglones.append(f"núcleos {r['nucleos']}  ms de procesador por petición {gasto}  esperas {r['esperas']}")
    renglones.append(f"empalmes {r['empalmes']}  confirmadas {r['confirmadas']}  guardadas {r['guardadas']}")
    return "\n   ".join(renglones)
