"""IDs deterministas compartidos entre la migración UUID y el seed.

La migración 0003 convierte los IDs enteros históricos con ``uuid5`` y el seed
usa la misma función para que las claves externas (por ejemplo el claim del
token) sigan apuntando a los mismos registros.
"""

from __future__ import annotations

from uuid import NAMESPACE_URL, UUID, uuid5

PREFIJO = "https://m3.local/ids"


def id_uuid_legacy(tabla: str, id_antiguo: int) -> UUID:
    """Devuelve el UUID estable que reemplaza al ID entero ``id_antiguo``."""

    return uuid5(NAMESPACE_URL, f"{PREFIJO}/{tabla}/{id_antiguo}")
