"""Cliente HTTP de M4: los dos PUT que M3 le debe a M4 y qué hacer con cada respuesta."""

from __future__ import annotations

import re

import httpx2

from app.aplicacion.puertos.cliente_m4 import ClienteM4, ResultadoEnvio, Veredicto
from app.dominio.aviso_m4 import AvisoM4, TipoAviso, formatear_instante
from app.infraestructura.m1.token import ProveedorDeTokenM1, TokenNoDisponible

_RUTAS = {
    TipoAviso.ESTADO_OPERATIVO: "estado-operativo",
    TipoAviso.UBICACION: "ubicacion",
}
_CODIGO_DE_PROBLEMA = re.compile(r"[A-Z0-9_]{1,60}")
# 401 (tras renovar el token), 408 y 429 piden volver a intentar; el resto de los 4xx no se arregla.
_ESTADOS_PASAJEROS = {401, 408, 429}


class ClienteM4Http(ClienteM4):
    def __init__(self, base_url: str, tokens: ProveedorDeTokenM1, *, http: httpx2.Client) -> None:
        self._base_url = base_url.rstrip("/")
        self._tokens = tokens
        self._http = http

    def enviar(self, aviso: AvisoM4) -> ResultadoEnvio:
        try:
            respuesta = self._put(aviso)
            if respuesta.status_code == 401:
                # El token pudo vencer o revocarse: se pide otro y se reintenta una vez.
                self._tokens.invalidar()
                respuesta = self._put(aviso)
        except TokenNoDisponible as error:
            return ResultadoEnvio(Veredicto.REINTENTAR, str(error))
        except httpx2.TransportError as error:
            return ResultadoEnvio(Veredicto.REINTENTAR, type(error).__name__)
        return self._veredicto(aviso, respuesta)

    def _put(self, aviso: AvisoM4) -> httpx2.Response:
        url = f"{self._base_url}/api/v1/conductores/{aviso.id_conductor}/{_RUTAS[aviso.tipo]}"
        return self._http.put(
            url,
            json=self._cuerpo(aviso),
            headers={
                "Authorization": f"Bearer {self._tokens.token()}",
                "X-Request-Id": str(aviso.id_evento),
            },
        )

    @staticmethod
    def _cuerpo(aviso: AvisoM4) -> dict:
        if aviso.tipo is TipoAviso.UBICACION:
            # El contrato de la ubicación no admite `event_id`: M4 ordena por el timestamp.
            return dict(aviso.contenido)
        return {
            "event_id": str(aviso.id_evento),
            **aviso.contenido,
            "timestamp_evento": formatear_instante(aviso.ocurrido_en),
        }

    @staticmethod
    def _veredicto(aviso: AvisoM4, respuesta: httpx2.Response) -> ResultadoEnvio:
        estado = respuesta.status_code
        if estado in (200, 201):
            return ResultadoEnvio(Veredicto.ENTREGADO)
        detalle = _detalle(respuesta)
        if estado == 409:
            return ResultadoEnvio(Veredicto.DESCARTADO, detalle)
        if estado == 404 and aviso.tipo is TipoAviso.UBICACION:
            # M4 puede no tener todavía al conductor: llega con el estado operativo previo.
            return ResultadoEnvio(Veredicto.REINTENTAR, detalle, m4_sin_estado=True)
        if estado >= 500 or estado in _ESTADOS_PASAJEROS:
            return ResultadoEnvio(Veredicto.REINTENTAR, detalle)
        return ResultadoEnvio(Veredicto.RECHAZADO, detalle)


def _detalle(respuesta: httpx2.Response) -> str:
    """El código HTTP y, si M4 lo informa, su código de aplicación (nunca el cuerpo entero)."""
    try:
        cuerpo = respuesta.json()
    except ValueError:
        return str(respuesta.status_code)
    codigo = cuerpo.get("code") if isinstance(cuerpo, dict) else None
    if isinstance(codigo, str) and _CODIGO_DE_PROBLEMA.fullmatch(codigo):
        return f"{respuesta.status_code} {codigo}"
    return str(respuesta.status_code)
