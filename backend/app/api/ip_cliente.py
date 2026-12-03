"""Resolución de la IP usada para rate limiting."""

from __future__ import annotations

from ipaddress import ip_address

from fastapi import Request

from app.api.configuracion import Settings


def _normalizar_ip(valor: str) -> str | None:
    """Devuelve una IP válida o ``None`` descartando puertos y corchetes."""
    texto = valor.strip()
    if not texto:
        return None
    if texto.startswith("[") and "]" in texto:
        texto = texto[1 : texto.index("]")]
    elif texto.count(":") == 1 and "." in texto:
        host, puerto = texto.rsplit(":", 1)
        if puerto.isdigit():
            texto = host
    try:
        return str(ip_address(texto))
    except ValueError:
        return None


def obtener_ip_cliente(request: Request, settings: Settings) -> str:
    """Obtiene la IP de confianza para aplicar cuotas.

    Azure Container Apps agrega la IP real como último valor de
    ``X-Forwarded-For`` y documenta que cualquier valor anterior debe validarse.
    Por eso solo se acepta el último valor cuando la confianza está habilitada;
    nunca se usa el primer valor aportado por el cliente.
    """
    peer = request.client.host if request.client is not None else "unknown"
    if not settings.TRUST_X_FORWARDED_FOR:
        return peer

    reenviadas = request.headers.getlist("x-forwarded-for")
    valores = [valor for cabecera in reenviadas for valor in cabecera.split(",") if valor.strip()]
    if not valores:
        return peer
    return _normalizar_ip(valores[-1]) or peer
