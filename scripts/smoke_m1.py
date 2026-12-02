#!/usr/bin/env python3
"""Smoke de la integración M3 con el Keycloak compartido de M1.

Pide tokens reales con client_credentials a los clientes de grupo del realm
`ds-2026-realm` y prueba las autorizaciones de M3 con cada rol.

Uso:
    export M1_GRUPO_14_SECRET=...   # M4
    export M1_GRUPO_13_SECRET=...   # M5
    export M1_GRUPO_17_SECRET=...   # M2
    export M1_GRUPO_15_SECRET=...   # M3
    python scripts/smoke_m1.py

Requiere `httpx` (está en backend/.venv).
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx

ID_CONDUCTOR_SEED = "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001"
REALM_POR_DEFECTO = "ds-2026-realm"
M1_URL_POR_DEFECTO = "http://localhost:8082"
API_URL_POR_DEFECTO = "http://localhost:8080/api/v1"

ROLES = {
    "M4": "ubicacion-be",
    "M5": "solicitud-be",
    "M2": "clientes-be",
    "M3": "conductores-be",
}


@dataclass
class Resultado:
    prueba: str
    ok: bool
    detalle: str


def _decodificar(token: str) -> dict:
    payload = token.split(".")[1]
    relleno = "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload + relleno))


def _token(
    cliente: httpx.Client,
    *,
    m1_url: str,
    realm: str,
    client_id: str,
    client_secret: str,
) -> str:
    respuesta = cliente.post(
        f"{m1_url}/realms/{realm}/protocol/openid-connect/token",
        data={
            "grant_type": "client_credentials",
            "client_id": client_id,
            "client_secret": client_secret,
        },
    )
    respuesta.raise_for_status()
    return respuesta.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _probar(
    resultados: list[Resultado],
    cliente: httpx.Client,
    *,
    nombre: str,
    metodo: str,
    url: str,
    headers: dict[str, str],
    esperado: int | tuple[int, ...],
    cuerpo: dict | None = None,
) -> None:
    respuesta = cliente.request(metodo, url, headers=headers, json=cuerpo)
    aceptados = esperado if isinstance(esperado, tuple) else (esperado,)
    detalle = str(respuesta.status_code)
    if respuesta.headers.get("content-type", "").startswith("application/json"):
        cuerpo_json = respuesta.json()
        codigo = cuerpo_json.get("codigo") if isinstance(cuerpo_json, dict) else None
        if codigo:
            detalle = f"{detalle} {codigo}"
    resultados.append(Resultado(nombre, respuesta.status_code in aceptados, detalle))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--m1-url",
        default=os.environ.get("M1_KEYCLOAK_PUBLIC_URL", M1_URL_POR_DEFECTO),
    )
    parser.add_argument(
        "--realm", default=os.environ.get("M1_REALM", REALM_POR_DEFECTO)
    )
    parser.add_argument(
        "--api-url", default=os.environ.get("API_URL", API_URL_POR_DEFECTO)
    )
    parser.add_argument(
        "--id-conductor",
        default=os.environ.get("M3_ID_CONDUCTOR", ID_CONDUCTOR_SEED),
    )
    parser.add_argument("--timeout", type=float, default=15.0)
    args = parser.parse_args()

    variables_secretos = {
        "M4": "M1_GRUPO_14_SECRET",
        "M5": "M1_GRUPO_13_SECRET",
        "M2": "M1_GRUPO_17_SECRET",
        "M3": "M1_GRUPO_15_SECRET",
    }
    if any(not os.environ.get(variable) for variable in variables_secretos.values()):
        print(
            "Faltan secretos de M1. Definí M1_GRUPO_14_SECRET (M4), "
            "M1_GRUPO_13_SECRET (M5), M1_GRUPO_17_SECRET (M2) y "
            "M1_GRUPO_15_SECRET (M3).",
            file=sys.stderr,
        )
        return 2
    secretos = {
        nombre: os.environ.get(variable) or ""
        for nombre, variable in variables_secretos.items()
    }

    ids = {
        "M4": os.environ.get("M1_GRUPO_14_CLIENT_ID", "grupo-14"),
        "M5": os.environ.get("M1_GRUPO_13_CLIENT_ID", "grupo-13"),
        "M2": os.environ.get("M1_GRUPO_17_CLIENT_ID", "grupo-17"),
        "M3": os.environ.get("M1_GRUPO_15_CLIENT_ID", "grupo-15"),
    }

    resultados: list[Resultado] = []
    with httpx.Client(timeout=args.timeout) as cliente:
        tokens: dict[str, str] = {}
        for nombre, client_id in ids.items():
            try:
                tokens[nombre] = _token(
                    cliente,
                    m1_url=args.m1_url,
                    realm=args.realm,
                    client_id=client_id,
                    client_secret=secretos[nombre] or "",
                )
            except httpx.HTTPError as error:
                print(
                    f"No se pudo obtener el token de {nombre}: {type(error).__name__}",
                    file=sys.stderr,
                )
                return 1

        for nombre, token in tokens.items():
            claims = _decodificar(token)
            # Los tokens de módulo traen `roles` de primer nivel; los de usuario, `realm_access`.
            roles = claims.get("roles", []) + claims.get("realm_access", {}).get("roles", [])
            esperado = ROLES[nombre]
            presente = esperado in roles
            resultados.append(
                Resultado(
                    f"token {nombre} trae {esperado}",
                    presente,
                    "rol presente" if presente else "rol ausente",
                )
            )

        base = args.api_url.rstrip("/")
        id_conductor = args.id_conductor
        m4 = _headers(tokens["M4"])
        m5 = _headers(tokens["M5"])
        m2 = _headers(tokens["M2"])

        # M4: lecturas permitidas.
        _probar(
            resultados,
            cliente,
            nombre="M4 lista conductores",
            metodo="GET",
            url=f"{base}/conductores",
            headers=m4,
            esperado=200,
        )
        for sufijo, nombre in (
            ("", "detalle"),
            ("/estado", "estado"),
            ("/ubicacion", "ubicacion"),
        ):
            _probar(
                resultados,
                cliente,
                nombre=f"M4 lee {nombre}",
                metodo="GET",
                url=f"{base}/conductores/{id_conductor}{sufijo}",
                headers=m4,
                esperado=200,
            )

        # M4: lecturas fuera de alcance.
        for sufijo, nombre in (
            ("/habilitacion", "habilitación"),
            ("/vehiculos", "vehículos"),
        ):
            _probar(
                resultados,
                cliente,
                nombre=f"M4 recibe 403 en {nombre}",
                metodo="GET",
                url=f"{base}/conductores/{id_conductor}{sufijo}",
                headers=m4,
                esperado=403,
            )

        # M5: lote de ofertas.
        lote = {
            "solicitud_id": str(uuid4()),
            "origen_latitud": -27.451,
            "origen_longitud": -58.986,
            "destino_latitud": -27.465,
            "destino_longitud": -58.975,
            "tipo_vehiculo": "AUTO",
            "ofertas": [
                {"oferta_id": str(uuid4()), "conductor_id": id_conductor},
            ],
            "vence_en": (datetime.now(UTC) + timedelta(minutes=5)).isoformat(),
        }
        _probar(
            resultados,
            cliente,
            nombre="M5 envía un lote",
            metodo="POST",
            url=f"{base}/solicitudes/ofertas/lotes",
            headers=m5,
            esperado=200,
            cuerpo=lote,
        )

        # M2: calificación al conductor.
        _probar(
            resultados,
            cliente,
            nombre="M2 califica al conductor",
            metodo="POST",
            url=f"{base}/conductores/{id_conductor}/calificaciones",
            headers=m2,
            esperado=201,
            cuerpo={"id_viaje": str(uuid4()), "puntaje": 5},
        )

        # Cruces de roles.
        _probar(
            resultados,
            cliente,
            nombre="M2 no envía ofertas",
            metodo="POST",
            url=f"{base}/solicitudes/ofertas/lotes",
            headers=m2,
            esperado=403,
            cuerpo=lote,
        )
        _probar(
            resultados,
            cliente,
            nombre="M5 no califica al conductor",
            metodo="POST",
            url=f"{base}/conductores/{id_conductor}/calificaciones",
            headers=m5,
            esperado=403,
            cuerpo={"id_viaje": str(uuid4()), "puntaje": 5},
        )

    print("\nResultados")
    print("==========")
    fallos = 0
    for resultado in resultados:
        estado = "OK " if resultado.ok else "FALLA"
        print(f"[{estado}] {resultado.prueba}: {resultado.detalle}")
        if not resultado.ok:
            fallos += 1
    print(f"\n{len(resultados) - fallos}/{len(resultados)} pruebas OK")
    return 0 if fallos == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
