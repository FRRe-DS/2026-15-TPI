"""Token de servicio de M3 ante M1 (Keycloak compartido), con `client_credentials`."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from threading import Lock

import httpx2


class TokenNoDisponible(Exception):
    """M1 no entregó un token (caído, credenciales rechazadas o respuesta inesperada)."""


class ProveedorDeTokenM1:
    """Pide el token una vez y lo reutiliza hasta poco antes de que venza."""

    def __init__(
        self,
        url_token: str,
        client_id: str,
        client_secret: str,
        *,
        http: httpx2.Client,
        ahora: Callable[[], datetime] = lambda: datetime.now(UTC),
        margen: timedelta = timedelta(seconds=30),
    ) -> None:
        self._url_token = url_token
        self._client_id = client_id
        self._client_secret = client_secret
        self._http = http
        self._ahora = ahora
        self._margen = margen
        self._candado = Lock()
        self._token: str | None = None
        self._vence: datetime | None = None

    def token(self) -> str:
        with self._candado:
            if self._token is not None and self._vence is not None:
                if self._ahora() < self._vence - self._margen:
                    return self._token
            self._token, self._vence = self._pedir()
            return self._token

    def invalidar(self) -> None:
        """Descarta el token guardado: el próximo `token()` pide uno nuevo."""
        with self._candado:
            self._token = None
            self._vence = None

    def _pedir(self) -> tuple[str, datetime]:
        try:
            respuesta = self._http.post(
                self._url_token,
                data={
                    "grant_type": "client_credentials",
                    "client_id": self._client_id,
                    "client_secret": self._client_secret,
                },
            )
        except httpx2.TransportError as error:
            raise TokenNoDisponible(
                f"no se pudo obtener el token de M1 ({type(error).__name__})"
            ) from None
        if respuesta.status_code != 200:
            raise TokenNoDisponible(f"no se pudo obtener el token de M1 ({respuesta.status_code})")
        try:
            cuerpo = respuesta.json()
            token = cuerpo["access_token"]
            vigencia = int(cuerpo["expires_in"])
        except (ValueError, KeyError, TypeError):
            raise TokenNoDisponible("M1 respondió un token con formato inesperado") from None
        return token, self._ahora() + timedelta(seconds=vigencia)
