"""python -m marea medir --salida resultados/1.json     una vuelta completa
python -m marea juntar resultados/*.json              une las vueltas en web/src/medicion.json
"""

import argparse
import json
import platform
import sys
from datetime import date
from pathlib import Path
from statistics import median

import psutil

from .correr import RAIZ, corrida, preparar, resumen
from .pasos import PASOS

RITMOS = (20, 40, 60, 80, 100, 130, 160, 200, 250, 300)
FILA = {"ritmo": 20, "fila": 60}  # 20 personas normales por segundo y 60 más sobre el mismo consultorio
ATIENDE = 99.0  # por ciento de personas a las que les fue bien


def _con_reintento(**kw) -> dict:
    """Un tropiezo del equipo no debe tirar una vuelta de veinte minutos; el segundo sí la detiene."""
    try:
        return corrida(**kw)
    except (RuntimeError, psutil.Error) as e:
        print("se repite:", e, file=sys.stderr)
        return corrida(**kw)


def medir(a: argparse.Namespace) -> None:
    preparar(PASOS["original"]["ref"])
    hechas = []
    for ritmo in a.ritmos:
        for nombre in a.pasos:
            r = {"paso": nombre, **_con_reintento(ritmo=ritmo, segundos=a.segundos, **PASOS[nombre])}
            hechas.append(r)
            print(f"[{nombre}] {resumen(r)}", flush=True)
    for nombre in a.pasos if a.fila else ():
        r = {"paso": nombre, **_con_reintento(segundos=a.segundos, **FILA, **PASOS[nombre])}
        hechas.append(r)
        print(f"[{nombre}] {resumen(r)}", flush=True)
    malas = [r for r in hechas if r["empalmes"] or r["guardadas"] < r["confirmadas"]]
    equipo = {"sistema": platform.system(), "nucleos": psutil.cpu_count(), "procesador": _procesador(), "python": platform.python_version()}
    a.salida.parent.mkdir(parents=True, exist_ok=True)
    a.salida.write_text(json.dumps({"fecha": str(date.today()), "equipo": equipo, "corridas": hechas}, ensure_ascii=False, indent=1), encoding="utf-8")
    if malas:
        sys.exit(f"{len(malas)} corridas dejaron citas encimadas o perdidas.")


def _procesador() -> str:
    cpuinfo = Path("/proc/cpuinfo")
    if cpuinfo.exists():
        return next((x.split(":")[1].strip() for x in cpuinfo.read_text().splitlines() if x.startswith("model name")), "?")
    return platform.processor()


def juntar(archivos: list[Path], salida: Path) -> dict:
    """La mediana de cada punto entre todas las vueltas. Los tiempos para la animación salen de la vuelta de en medio."""
    vueltas = [json.loads(f.read_text(encoding="utf-8")) for f in archivos]
    puntos: dict[tuple, list[dict]] = {}
    for v in vueltas:
        for c in v["corridas"]:
            puntos.setdefault((c["paso"], c["ritmo"], c["fila"]), []).append(c)
    incompletos = [k for k, cs in puntos.items() if len(cs) != len(vueltas)]
    if incompletos:
        raise SystemExit(f"Faltan corridas de {incompletos}")
    pasos: dict[str, dict] = {p: {"ritmos": []} for p in PASOS if any(k[0] == p for k in puntos)}
    for (paso, ritmo, fila), cs in sorted(puntos.items(), key=lambda x: x[0][1]):
        medio = sorted(cs, key=lambda c: c["normal"]["porcentaje_bien"])[len(cs) // 2]
        n = medio["normal"]
        punto = {
            "ritmo": ritmo,
            "bien": medio["normal"]["porcentaje_bien"],
            "vueltas": [c["normal"]["porcentaje_bien"] for c in cs],
            "p95": round(median(c["normal"]["respuesta"]["p95"] for c in cs)),
            "nucleos": {k: round(median(c["nucleos"][k] for c in cs), 2) for k in ("api", "base")},
            "llegaron": n["llegaron"],
            "fuera": n["no_cupieron"] + n["sin_terminar"],
            "fines": n["fines"],
        }
        if fila:
            pasos[paso]["fila"] = {**punto, "fila": fila, "bien_fila": medio["en_fila"]["porcentaje_bien"]}
        else:
            pasos[paso]["ritmos"].append(punto)
    for p in pasos.values():
        p["aguanta"] = aguanta(p["ritmos"])
    corridas = [c for cs in puntos.values() for c in cs]
    for nombre, p in pasos.items():
        # Guardadas, pero la persona se fue o seguía esperando sin saberlo.
        p["sin_avisar"] = sum(max(0, c["guardadas"] - c["confirmadas"]) for c in corridas if c["paso"] == nombre)
    total = {
        "fecha": max(v["fecha"] for v in vueltas),
        "equipo": vueltas[0]["equipo"],
        "vueltas": len(vueltas),
        "segundos": corridas[0]["segundos"],
        "versiones": {p: next(c["version"] for c in corridas if c["paso"] == p) for p in pasos},
        "corridas": len(corridas),
        "personas": sum(c[g]["llegaron"] for c in corridas for g in ("normal", "en_fila") if g in c),
        "citas": sum(c["confirmadas"] for c in corridas),
        "empalmes": sum(c["empalmes"] for c in corridas),
        "perdidas": sum(max(0, c["confirmadas"] - c["guardadas"]) for c in corridas),
        "pasos": pasos,
    }
    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text(json.dumps(total, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    return total


def aguanta(ritmos: list[dict]) -> int:
    """El ritmo más alto en el que todas las vueltas atendieron bien, sin que ninguno menor haya fallado."""
    mejor = 0
    for p in ritmos:
        if min(p["vueltas"]) < ATIENDE:
            break
        mejor = p["ritmo"]
    return mejor


def main() -> None:
    q = argparse.ArgumentParser(prog="marea", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ordenes = q.add_subparsers(dest="orden", required=True)
    m = ordenes.add_parser("medir")
    m.add_argument("--salida", type=Path, required=True)
    m.add_argument("--ritmos", type=int, nargs="+", default=list(RITMOS))
    m.add_argument("--pasos", nargs="+", choices=list(PASOS), default=list(PASOS))
    m.add_argument("--segundos", type=int, default=15)
    m.add_argument("--fila", action=argparse.BooleanOptionalAction, default=True)
    j = ordenes.add_parser("juntar")
    j.add_argument("archivos", type=Path, nargs="+")
    j.add_argument("--salida", type=Path, default=RAIZ / "web" / "src" / "medicion.json")
    a = q.parse_args()
    if a.orden == "medir":
        medir(a)
    else:
        t = juntar(a.archivos, a.salida)
        for nombre, p in t["pasos"].items():
            print(f"{nombre:<9} aguanta {p['aguanta']:>4} por segundo")


if __name__ == "__main__":
    main()
