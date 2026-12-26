import json

import pytest

from marea.__main__ import aguanta, juntar
from marea.correr import _grupo


def corrida(paso, ritmo, bien, *, fila=0, empalmes=0, confirmadas=10, guardadas=10):
    grupo = {
        "llegaron": 100,
        "porcentaje_bien": bien,
        "no_cupieron": 0,
        "sin_terminar": 3,
        "respuesta": {"p50": 5, "p95": 100 - bien, "p99": 9, "max": 9},
        "fines": {"bien": {"personas": int(bien), "ms": [1, 2, 3]}},
    }
    return {
        "paso": paso,
        "version": "abc",
        "ritmo": ritmo,
        "fila": fila,
        "segundos": 5,
        "normal": grupo,
        "empalmes": empalmes,
        "confirmadas": confirmadas,
        "guardadas": guardadas,
        "nucleos": {"api": 1.0, "base": 0.5},
        **({"en_fila": {**grupo, "porcentaje_bien": 50}} if fila else {}),
    }


def vuelta(ruta, corridas):
    ruta.write_text(json.dumps({"fecha": "2026-12-26", "equipo": {"nucleos": 4}, "corridas": corridas}), encoding="utf-8")
    return ruta


def test_toma_la_peor_vuelta_y_exige_que_todas_las_vueltas_aguanten(tmp_path):
    vueltas = [
        vuelta(tmp_path / f"{i}.json", [corrida("original", 20, 100), corrida("original", 40, bien), corrida("original", 20, 90, fila=60)])
        for i, bien in enumerate((100, 97, 99.5))
    ]
    t = juntar(vueltas, tmp_path / "s.json")
    p = t["pasos"]["original"]
    assert [x["bien"] for x in p["ritmos"]] == [100, 97]
    assert [x["p95"] for x in p["ritmos"]] == [0, 3]
    assert p["aguanta"] == 20  # en 40, una vuelta de tres quedó en 97
    assert (p["fila"]["bien"], p["fila"]["bien_fila"], p["fila"]["fila"]) == (90, 50, 60)
    assert (t["personas"], t["corridas"], t["vueltas"]) == (3 * 400, 9, 3)
    assert json.loads((tmp_path / "s.json").read_text(encoding="utf-8")) == t


def test_cuenta_las_citas_encimadas_y_las_perdidas(tmp_path):
    t = juntar(
        [vuelta(tmp_path / "a.json", [corrida("cupo", 20, 100, empalmes=2, confirmadas=12, guardadas=10), corrida("cupo", 40, 100, confirmadas=5, guardadas=9)])],
        tmp_path / "s.json",
    )
    assert (t["empalmes"], t["perdidas"], t["citas"]) == (2, 2, 17)
    assert t["pasos"]["cupo"]["sin_avisar"] == 4
    assert t["pasos"]["cupo"]["ritmos"][0]["fuera"] == 3


def test_no_junta_vueltas_incompletas(tmp_path):
    a = vuelta(tmp_path / "a.json", [corrida("cupo", 20, 100), corrida("cupo", 40, 100)])
    b = vuelta(tmp_path / "b.json", [corrida("cupo", 20, 100)])
    with pytest.raises(SystemExit, match="40"):
        juntar([a, b], tmp_path / "s.json")


def test_un_ritmo_alto_que_sale_bien_no_tapa_uno_menor_que_fallo():
    assert aguanta([{"ritmo": 20, "vueltas": [100]}, {"ritmo": 40, "vueltas": [80]}, {"ritmo": 60, "vueltas": [100]}]) == 20
    assert aguanta([{"ritmo": 20, "vueltas": [50]}]) == 0


def test_quien_seguia_esperando_al_final_cuenta_como_mal_atendido():
    m = {
        "persona{grupo:normal,fin:bien}": {"values": {"count": 60, "min": 1, "max": 9}},
        "persona{grupo:normal,fin:lenta}": {"values": {"count": 10, "min": 1, "max": 9}},
        "dropped_iterations{scenario:normal}": {"values": {"count": 5}},
    }
    g = _grupo(m, "normal", 100)
    assert (g["llegaron"], g["no_cupieron"], g["sin_terminar"], g["porcentaje_bien"]) == (100, 5, 25, 60)
