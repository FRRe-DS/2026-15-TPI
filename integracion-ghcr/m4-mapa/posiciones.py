"""Lector de solo lectura de las posiciones que M4 tiene guardadas en su Redis.

Solo para la demo local: M4 no expone un GET de ubicación, así que su mapa no
puede mostrar a los conductores que le informa M3. Este proceso no escribe nada.
"""

import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import redis

BASE = ":app.modelos.cache_models."
cliente = redis.Redis(
    host=os.environ.get("REDIS_HOST", "m4-redis"), port=6379, decode_responses=True
)


def posiciones() -> list:
    salida = []
    for clave in cliente.scan_iter(f"{BASE}UbicacionesCond:*"):
        datos = cliente.hgetall(clave)
        if not datos:
            continue
        conductor = datos["conductor_id"]
        geo = json.loads(datos["geo"])
        estado = cliente.hgetall(f"{BASE}CacheEstOp:{conductor}")
        if estado.get("connected") != "1":
            situacion = "Sin estado" if not estado else "Desconectado"
        else:
            situacion = "Disponible" if estado.get("available") == "1" else "Ocupado"
        salida.append(
            {
                "id": conductor,
                "lat": geo["latitud"],
                "lon": geo["longitud"],
                "actualizado": datos.get("timestamp_ubicacion"),
                "estado": situacion,
            }
        )
    return salida


class Manejador(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            codigo, cuerpo = 200, posiciones()
        except Exception as error:  # el mapa reintenta solo
            codigo, cuerpo = 503, {"error": type(error).__name__}
        contenido = json.dumps(cuerpo).encode()
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(contenido)))
        self.end_headers()
        self.wfile.write(contenido)

    def log_message(self, *args):
        pass


ThreadingHTTPServer(("0.0.0.0", 8090), Manejador).serve_forever()
