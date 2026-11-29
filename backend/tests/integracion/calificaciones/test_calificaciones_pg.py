"""Calificaciones por HTTP contra PostgreSQL real: persistencia, idempotencia y totales."""

from __future__ import annotations

from uuid import UUID, uuid4

import pytest
from app.infraestructura.db.modelos import Calificacion as CalificacionOrm
from app.infraestructura.db.modelos import CalificacionCliente as CalificacionClienteOrm
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

URL_CONDUCTOR = "/api/v1/conductores/{id_conductor}"
URL_CALIFICACIONES = "/api/v1/conductores/{id_conductor}/calificaciones"
URL_CLIENTE = "/api/v1/conductores/{id_conductor}/calificaciones-cliente"


def crear_conductor(sesion: Session, dni: str = "30123456") -> ConductorOrm:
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


def contar_calificaciones(fabrica_sesiones: sessionmaker[Session]) -> int:
    with fabrica_sesiones() as sesion:
        return sesion.scalar(select(func.count()).select_from(CalificacionOrm)) or 0


def contar_calificaciones_cliente(fabrica_sesiones: sessionmaker[Session]) -> int:
    with fabrica_sesiones() as sesion:
        return sesion.scalar(select(func.count()).select_from(CalificacionClienteOrm)) or 0


def totales_conductor(
    fabrica_sesiones: sessionmaker[Session], id_conductor: UUID
) -> tuple[int, int]:
    with fabrica_sesiones() as sesion:
        fila = sesion.get(ConductorOrm, id_conductor)
        assert fila is not None
        return fila.suma_puntajes, fila.cantidad_calificaciones


def post_calificacion(
    cliente_api: TestClient,
    id_conductor: UUID,
    *,
    id_viaje: UUID,
    puntaje: int,
    headers: dict[str, str],
):
    return cliente_api.post(
        URL_CALIFICACIONES.format(id_conductor=id_conductor),
        json={"id_viaje": str(id_viaje), "puntaje": puntaje},
        headers=headers,
    )


def test_servicio_califica_al_conductor_y_actualiza_totales_y_promedio(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
    headers_operador: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd)

    for puntaje in (5, 4, 4):
        respuesta = post_calificacion(
            cliente_api,
            conductor.id_conductor,
            id_viaje=uuid4(),
            puntaje=puntaje,
            headers=headers_servicio,
        )
        assert respuesta.status_code == 201, respuesta.text

    assert contar_calificaciones(fabrica_sesiones) == 3
    assert totales_conductor(fabrica_sesiones, conductor.id_conductor) == (13, 3)

    detalle = cliente_api.get(
        URL_CONDUCTOR.format(id_conductor=conductor.id_conductor),
        headers=headers_operador,
    )
    assert detalle.status_code == 200, detalle.text
    assert detalle.json()["cantidad_calificaciones"] == 3
    assert detalle.json()["puntaje_promedio"] == pytest.approx(4.33)


def test_reenvio_identico_responde_201_y_no_duplica_los_totales(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd)
    id_viaje = uuid4()

    primera = post_calificacion(
        cliente_api,
        conductor.id_conductor,
        id_viaje=id_viaje,
        puntaje=5,
        headers=headers_servicio,
    )
    segunda = post_calificacion(
        cliente_api,
        conductor.id_conductor,
        id_viaje=id_viaje,
        puntaje=5,
        headers=headers_servicio,
    )

    assert primera.status_code == 201, primera.text
    assert segunda.status_code == 201, segunda.text
    assert segunda.json() == primera.json()
    assert contar_calificaciones(fabrica_sesiones) == 1
    assert totales_conductor(fabrica_sesiones, conductor.id_conductor) == (5, 1)


def test_otro_puntaje_para_el_mismo_viaje_responde_409_y_no_toca_los_totales(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd)
    id_viaje = uuid4()

    assert (
        post_calificacion(
            cliente_api,
            conductor.id_conductor,
            id_viaje=id_viaje,
            puntaje=5,
            headers=headers_servicio,
        ).status_code
        == 201
    )

    respuesta = post_calificacion(
        cliente_api,
        conductor.id_conductor,
        id_viaje=id_viaje,
        puntaje=4,
        headers=headers_servicio,
    )

    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "CALIFICACION_DUPLICADA"
    assert contar_calificaciones(fabrica_sesiones) == 1
    assert totales_conductor(fabrica_sesiones, conductor.id_conductor) == (5, 1)


@pytest.mark.parametrize("puntaje", [0, 6])
def test_puntaje_fuera_de_rango_responde_422_y_no_persiste(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
    puntaje: int,
) -> None:
    conductor = crear_conductor(sesion_bd)

    respuesta = post_calificacion(
        cliente_api,
        conductor.id_conductor,
        id_viaje=uuid4(),
        puntaje=puntaje,
        headers=headers_servicio,
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["codigo"] == "DATOS_INVALIDOS"
    assert contar_calificaciones(fabrica_sesiones) == 0
    assert totales_conductor(fabrica_sesiones, conductor.id_conductor) == (0, 0)


def test_conductor_inexistente_responde_404_y_no_persiste(
    cliente_api: TestClient,
    fabrica_sesiones: sessionmaker[Session],
    headers_servicio: dict[str, str],
) -> None:
    respuesta = post_calificacion(
        cliente_api,
        uuid4(),
        id_viaje=uuid4(),
        puntaje=5,
        headers=headers_servicio,
    )

    assert respuesta.status_code == 404
    assert respuesta.json()["codigo"] == "NO_ENCONTRADO"
    assert contar_calificaciones(fabrica_sesiones) == 0


def test_el_conductor_califica_al_cliente_y_persiste_los_datos(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
) -> None:
    conductor = crear_conductor(sesion_bd)
    id_viaje = uuid4()
    id_cliente = uuid4()
    comentario = "Puntual y amable."

    respuesta = cliente_api.post(
        URL_CLIENTE.format(id_conductor=conductor.id_conductor),
        json={
            "id_viaje": str(id_viaje),
            "id_cliente": str(id_cliente),
            "puntaje_cli": 4,
            "comentario_cli": comentario,
        },
        headers=headers_conductor_de(conductor.id_conductor),
    )

    assert respuesta.status_code == 201, respuesta.text
    assert respuesta.json()["id_conductor"] == str(conductor.id_conductor)
    assert respuesta.json()["id_viaje"] == str(id_viaje)
    assert respuesta.json()["id_cliente"] == str(id_cliente)
    assert respuesta.json()["puntaje_cli"] == 4
    assert respuesta.json()["comentario_cli"] == comentario

    with fabrica_sesiones() as sesion:
        fila = sesion.scalar(
            select(CalificacionClienteOrm).where(
                CalificacionClienteOrm.id_conductor == conductor.id_conductor,
                CalificacionClienteOrm.id_viaje == id_viaje,
            )
        )
    assert fila is not None
    assert fila.puntaje_cli == 4
    assert fila.comentario_cli == comentario
    assert contar_calificaciones_cliente(fabrica_sesiones) == 1


def test_el_operador_tambien_puede_calificar_al_cliente(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_operador: dict[str, str],
) -> None:
    conductor = crear_conductor(sesion_bd)

    respuesta = cliente_api.post(
        URL_CLIENTE.format(id_conductor=conductor.id_conductor),
        json={
            "id_viaje": str(uuid4()),
            "id_cliente": str(uuid4()),
            "puntaje_cli": 5,
        },
        headers=headers_operador,
    )

    assert respuesta.status_code == 201, respuesta.text
    assert contar_calificaciones_cliente(fabrica_sesiones) == 1


def test_reenvio_identico_responde_201_y_no_duplica_la_fila(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
) -> None:
    conductor = crear_conductor(sesion_bd)
    cuerpo = {
        "id_viaje": str(uuid4()),
        "id_cliente": str(uuid4()),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }
    headers = headers_conductor_de(conductor.id_conductor)
    url = URL_CLIENTE.format(id_conductor=conductor.id_conductor)

    primera = cliente_api.post(url, json=cuerpo, headers=headers)
    segunda = cliente_api.post(url, json=cuerpo, headers=headers)

    assert primera.status_code == 201, primera.text
    assert segunda.status_code == 201, segunda.text
    assert segunda.json() == primera.json()
    assert contar_calificaciones_cliente(fabrica_sesiones) == 1


@pytest.mark.parametrize(
    "cambio",
    [{"puntaje_cli": 2}, {"comentario_cli": "Otro comentario."}],
    ids=["puntaje", "comentario"],
)
def test_otro_puntaje_o_comentario_responde_409_y_no_toca_la_fila(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
    cambio: dict[str, object],
) -> None:
    conductor = crear_conductor(sesion_bd)
    cuerpo = {
        "id_viaje": str(uuid4()),
        "id_cliente": str(uuid4()),
        "puntaje_cli": 4,
        "comentario_cli": "Puntual y amable.",
    }
    headers = headers_conductor_de(conductor.id_conductor)
    url = URL_CLIENTE.format(id_conductor=conductor.id_conductor)

    assert cliente_api.post(url, json=cuerpo, headers=headers).status_code == 201

    respuesta = cliente_api.post(url, json=cuerpo | cambio, headers=headers)

    assert respuesta.status_code == 409
    assert respuesta.json()["codigo"] == "CALIFICACION_DUPLICADA"
    assert contar_calificaciones_cliente(fabrica_sesiones) == 1
    with fabrica_sesiones() as sesion:
        fila = sesion.scalar(select(CalificacionClienteOrm))
    assert fila is not None
    assert fila.puntaje_cli == 4
    assert fila.comentario_cli == "Puntual y amable."


def test_otro_conductor_puede_calificar_el_mismo_viaje(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
) -> None:
    ana = crear_conductor(sesion_bd, "30123456")
    bruno = crear_conductor(sesion_bd, "30123457")
    id_viaje = uuid4()

    for conductor in (ana, bruno):
        respuesta = cliente_api.post(
            URL_CLIENTE.format(id_conductor=conductor.id_conductor),
            json={
                "id_viaje": str(id_viaje),
                "id_cliente": str(uuid4()),
                "puntaje_cli": 4,
            },
            headers=headers_conductor_de(conductor.id_conductor),
        )
        assert respuesta.status_code == 201, respuesta.text

    assert contar_calificaciones_cliente(fabrica_sesiones) == 2


def test_un_conductor_no_puede_calificar_al_cliente_de_otro(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
) -> None:
    duenio = crear_conductor(sesion_bd, "30123456")
    intruso = crear_conductor(sesion_bd, "30123457")

    respuesta = cliente_api.post(
        URL_CLIENTE.format(id_conductor=duenio.id_conductor),
        json={
            "id_viaje": str(uuid4()),
            "id_cliente": str(uuid4()),
            "puntaje_cli": 4,
        },
        headers=headers_conductor_de(intruso.id_conductor),
    )

    assert respuesta.status_code == 403
    assert respuesta.json()["codigo"] == "ACCESO_PROHIBIDO"
    assert contar_calificaciones_cliente(fabrica_sesiones) == 0


def test_comentario_de_mas_de_500_caracteres_responde_422_y_no_persiste(
    cliente_api: TestClient,
    sesion_bd: Session,
    fabrica_sesiones: sessionmaker[Session],
    headers_conductor_de,
) -> None:
    conductor = crear_conductor(sesion_bd)

    respuesta = cliente_api.post(
        URL_CLIENTE.format(id_conductor=conductor.id_conductor),
        json={
            "id_viaje": str(uuid4()),
            "id_cliente": str(uuid4()),
            "puntaje_cli": 4,
            "comentario_cli": "x" * 501,
        },
        headers=headers_conductor_de(conductor.id_conductor),
    )

    assert respuesta.status_code == 422
    assert respuesta.json()["codigo"] == "DATOS_INVALIDOS"
    assert contar_calificaciones_cliente(fabrica_sesiones) == 0
