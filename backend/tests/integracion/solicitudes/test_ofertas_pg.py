"""Ofertas por HTTP contra PostgreSQL real: persistencia, idempotencia y atomicidad."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.db.modelos import Solicitud as SolicitudOrm
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

URL_LOTE = "/api/v1/solicitudes/ofertas/lotes"
URL_SOLICITUDES = "/api/v1/conductores/{id_conductor}/solicitudes"
LATITUD = -31.6107
LONGITUD = -60.6973
LATITUD_DESTINO = -31.7333
LONGITUD_DESTINO = -60.5297


def crear_conductor(sesion: Session, dni: str) -> ConductorOrm:
    fila = ConductorOrm(
        dni=dni,
        nombre="Ana",
        apellido="Pérez",
        telefono="+5493624000001",
        email=f"conductor-{dni}@m3.local",
        estado_habilitacion="APROBADA",
        estado="DISPONIBLE",
    )
    sesion.add(fila)
    sesion.commit()
    return fila


def cuerpo_lote(
    ofertas: list[tuple[UUID, UUID]],
    *,
    solicitud_id: UUID | None = None,
    vence_en: datetime | None = None,
    **cambios: object,
) -> dict[str, object]:
    datos: dict[str, object] = {
        "solicitud_id": str(solicitud_id or uuid4()),
        "origen_latitud": LATITUD,
        "origen_longitud": LONGITUD,
        "destino_latitud": LATITUD_DESTINO,
        "destino_longitud": LONGITUD_DESTINO,
        "tipo_vehiculo": "AUTO",
        "ofertas": [
            {"oferta_id": str(oferta_id), "conductor_id": str(id_conductor)}
            for oferta_id, id_conductor in ofertas
        ],
        "vence_en": (vence_en or datetime.now(UTC) + timedelta(hours=1)).isoformat(),
    }
    datos.update(cambios)
    return datos


def contar_solicitudes(fabrica_sesiones: sessionmaker[Session]) -> int:
    with fabrica_sesiones() as sesion:
        return sesion.scalar(select(func.count()).select_from(SolicitudOrm)) or 0


def test_lote_valido_persiste_las_ofertas_pendientes_y_se_listan(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
    headers_operador: dict[str, str],
) -> None:
    ana = crear_conductor(sesion_bd, "30123456")
    bruno = crear_conductor(sesion_bd, "30123457")
    solicitud_id = uuid4()
    ofertas = [(uuid4(), ana.id_conductor), (uuid4(), bruno.id_conductor)]
    vence_en = datetime.now(UTC) + timedelta(hours=1)

    respuesta = cliente_api.post(
        URL_LOTE,
        json=cuerpo_lote(ofertas, solicitud_id=solicitud_id, vence_en=vence_en),
        headers=headers_servicio,
    )

    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {
        "solicitud_id": str(solicitud_id),
        "ofertas_recibidas": 2,
    }
    assert contar_solicitudes(fabrica_sesiones) == 2

    for oferta_id, id_conductor in ofertas:
        listado = cliente_api.get(
            URL_SOLICITUDES.format(id_conductor=id_conductor),
            headers=headers_operador,
        )
        assert listado.status_code == 200, listado.text
        [solicitud] = listado.json()
        assert solicitud["oferta_id"] == str(oferta_id)
        assert solicitud["solicitud_id"] == str(solicitud_id)
        assert solicitud["id_conductor"] == str(id_conductor)
        assert solicitud["estado"] == "PENDIENTE"
        assert solicitud["tipo_vehiculo"] == "AUTO"
        assert datetime.fromisoformat(solicitud["vence_en"]) == vence_en


def test_reenvio_identico_responde_200_y_no_agrega_filas(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd, "30123456")
    cuerpo = cuerpo_lote([(uuid4(), conductor.id_conductor)])

    primera = cliente_api.post(URL_LOTE, json=cuerpo, headers=headers_servicio)
    segunda = cliente_api.post(URL_LOTE, json=cuerpo, headers=headers_servicio)

    assert primera.status_code == 200, primera.text
    assert segunda.status_code == 200, segunda.text
    assert segunda.json() == primera.json()
    assert contar_solicitudes(fabrica_sesiones) == 1


def test_mismo_oferta_id_con_otros_datos_responde_409_y_no_persiste_el_resto(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    ana = crear_conductor(sesion_bd, "30123456")
    bruno = crear_conductor(sesion_bd, "30123457")
    oferta_repetida = uuid4()
    oferta_nueva = uuid4()
    primera = cuerpo_lote([(oferta_repetida, ana.id_conductor)])

    assert cliente_api.post(URL_LOTE, json=primera, headers=headers_servicio).status_code == 200

    segunda = cuerpo_lote(
        [(oferta_repetida, ana.id_conductor), (oferta_nueva, bruno.id_conductor)],
        destino_latitud=LATITUD_DESTINO - 0.5,
    )
    respuesta = cliente_api.post(URL_LOTE, json=segunda, headers=headers_servicio)

    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "SOLICITUD_DUPLICADA"
    assert contar_solicitudes(fabrica_sesiones) == 1


def test_lote_vencido_responde_422_y_no_persiste(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd, "30123456")
    cuerpo = cuerpo_lote(
        [(uuid4(), conductor.id_conductor)],
        vence_en=datetime.now(UTC) - timedelta(minutes=1),
    )

    respuesta = cliente_api.post(URL_LOTE, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 422
    assert respuesta.json()["codigo"] == "DATOS_INVALIDOS"
    assert contar_solicitudes(fabrica_sesiones) == 0


def test_conductor_inexistente_responde_404_y_no_persiste_el_lote(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd, "30123456")
    cuerpo = cuerpo_lote(
        [(uuid4(), conductor.id_conductor), (uuid4(), uuid4())],
    )

    respuesta = cliente_api.post(URL_LOTE, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"
    assert contar_solicitudes(fabrica_sesiones) == 0


def test_lote_con_una_oferta_invalida_no_persiste_ninguna(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd, "30123456")
    cuerpo = cuerpo_lote(
        [(uuid4(), conductor.id_conductor), (uuid4(), conductor.id_conductor)],
    )

    respuesta = cliente_api.post(URL_LOTE, json=cuerpo, headers=headers_servicio)

    assert respuesta.status_code == 422
    assert respuesta.json()["codigo"] == "DATOS_INVALIDOS"
    assert contar_solicitudes(fabrica_sesiones) == 0
