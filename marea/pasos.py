"""Los cuatro pasos que se comparan. Cada uno agrega un cambio al anterior."""

import os

ORIGINAL = os.environ.get("MAREA_ORIGINAL", "f16931e")
MEJORADA = os.environ.get("MAREA_MEJORADA", "2432553")
LIGERO = ("--no-access-log", "--http", "httptools")
SIN_CUPO = {"EN_CURSO_MAX": "1000000"}

PASOS = {
    "original": {"ref": ORIGINAL},
    "ligera": {"ref": MEJORADA, "opciones": LIGERO, "entorno": SIN_CUPO},
    "cupo": {"ref": MEJORADA, "opciones": LIGERO},
    "procesos": {"ref": MEJORADA, "opciones": LIGERO, "procesos": 4},
}
