"""El repositorio SQL de solicitudes persiste ofertas del contrato 3.0.0.

`guardar` inserta con `oferta_id` y hace flush (no commit), `obtener` busca por
`oferta_id` y `listar_por_conductor` ordena por alta. La base defiende los enums,
los rangos de coordenadas y la unicidad del `oferta_id`.
"""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.dominio.errores import DatosInvalidos, SolicitudDuplicada
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoVehiculo
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.repositorios.sql_solicitudes import SqlRepositorioSolicitudes
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

AHORA = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)
VENCE_EN = AHORA + timedelta(minutes=2)
PENDIENTE = EstadoSolicitud.PENDIENTE
VENCIDA = EstadoSolicitud.VENCIDA
AUTO = TipoVehiculo.AUTO
MOTO = TipoVehiculo.MOTO
LATITUD = -27.4511
LONGITUD = -58.9867
LATITUD_DESTINO = LATITUD + 1
LONGITUD_DESTINO = LONGITUD + 1


@pytest.fixture
def repositorio(sesion_bd):
    return SqlRepositorioSolicitudes(sesion_bd)


def sembrar_conductor(sesion, dni="30123456"):
    fila = ConductorOrm(
        dni=dni,
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
    )
    sesion.add(fila)
    sesion.flush()
    return fila.id_conductor


def nueva_solicitud(
    id_conductor,
    *,
    oferta_id=None,
    solicitud_id=None,
    estado=PENDIENTE,
    tipo_vehiculo=AUTO,
    vence_en=VENCE_EN,
):
    return Solicitud(
        id=oferta_id if oferta_id is not None else uuid4(),
        solicitud_id=solicitud_id if solicitud_id is not None else uuid4(),
        id_conductor=id_conductor,
        tipo_vehiculo=tipo_vehiculo,
        origen_latitud=LATITUD,
        origen_longitud=LONGITUD,
        destino_latitud=LATITUD_DESTINO,
        destino_longitud=LONGITUD_DESTINO,
        vence_en=vence_en,
        estado=estado,
    )


def leer_desde_otra_sesion(fabrica_sesiones, oferta_id):
    with fabrica_sesiones() as otra_sesion:
        return SqlRepositorioSolicitudes(otra_sesion).obtener(oferta_id)


@pytest.mark.parametrize("estado", [PENDIENTE, VENCIDA])
def test_guardar_y_obtener_persisten_todos_los_campos(
    repositorio, sesion_bd, fabrica_sesiones, estado
):
    id_conductor = sembrar_conductor(sesion_bd)
    solicitud = nueva_solicitud(id_conductor, estado=estado, tipo_vehiculo=MOTO)

    guardada = repositorio.guardar(solicitud)
    sesion_bd.commit()

    leida = leer_desde_otra_sesion(fabrica_sesiones, guardada.id)

    assert isinstance(leida, Solicitud)
    assert leida.id == guardada.id
    assert leida.solicitud_id == solicitud.solicitud_id
    assert leida.id_conductor == id_conductor
    assert leida.tipo_vehiculo is MOTO
    assert (
        leida.origen_latitud,
        leida.origen_longitud,
        leida.destino_latitud,
        leida.destino_longitud,
    ) == (LATITUD, LONGITUD, LATITUD_DESTINO, LONGITUD_DESTINO)
    assert leida.vence_en == VENCE_EN
    assert leida.estado is estado
    assert leida.fecha_alta is not None


def test_guardar_hace_flush_y_no_commit(repositorio, sesion_bd, fabrica_sesiones):
    id_conductor = sembrar_conductor(sesion_bd)
    guardada = repositorio.guardar(nueva_solicitud(id_conductor))

    assert leer_desde_otra_sesion(fabrica_sesiones, guardada.id) is None

    sesion_bd.commit()
    assert leer_desde_otra_sesion(fabrica_sesiones, guardada.id) is not None


def test_guardar_sin_oferta_id_lanza_datos_invalidos(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    solicitud = nueva_solicitud(id_conductor)
    solicitud.id = None

    with pytest.raises(DatosInvalidos):
        repositorio.guardar(solicitud)

    assert sesion_bd.execute(text("SELECT count(*) FROM solicitud")).scalar_one() == 0


def test_guardar_un_oferta_id_repetido_lanza_solicitud_duplicada(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    oferta_id = uuid4()
    repositorio.guardar(nueva_solicitud(id_conductor, oferta_id=oferta_id))
    sesion_bd.commit()

    with pytest.raises(SolicitudDuplicada):
        repositorio.guardar(nueva_solicitud(id_conductor, oferta_id=oferta_id))
    sesion_bd.commit()

    assert sesion_bd.execute(text("SELECT count(*) FROM solicitud")).scalar_one() == 1


def test_guardar_para_un_conductor_inexistente_propaga_el_integrity_error(repositorio, sesion_bd):
    with pytest.raises(IntegrityError):
        repositorio.guardar(nueva_solicitud(uuid4()))

    assert sesion_bd.execute(text("SELECT count(*) FROM solicitud")).scalar_one() == 0


def test_obtener_una_oferta_inexistente_devuelve_none(repositorio):
    assert repositorio.obtener(uuid4()) is None


def test_listar_por_conductor_devuelve_solo_las_suyas_en_orden_de_alta(
    repositorio, sesion_bd, fabrica_sesiones
):
    duenio = sembrar_conductor(sesion_bd, "30000001")
    otro = sembrar_conductor(sesion_bd, "30000002")
    primera = repositorio.guardar(nueva_solicitud(duenio))
    sesion_bd.commit()
    repositorio.guardar(nueva_solicitud(otro, tipo_vehiculo=MOTO))
    sesion_bd.commit()
    segunda = repositorio.guardar(nueva_solicitud(duenio, estado=VENCIDA))
    sesion_bd.commit()

    with fabrica_sesiones() as otra_sesion:
        resultado = SqlRepositorioSolicitudes(otra_sesion).listar_por_conductor(duenio)

    assert [s.id for s in resultado] == [primera.id, segunda.id]
    assert [s.id_conductor for s in resultado] == [duenio, duenio]
    assert [s.solicitud_id for s in resultado] == [primera.solicitud_id, segunda.solicitud_id]
    assert [s.estado for s in resultado] == [PENDIENTE, VENCIDA]


def test_listar_por_conductor_sin_solicitudes_o_inexistente_devuelve_lista_vacia(repositorio):
    assert repositorio.listar_por_conductor(uuid4()) == []


@pytest.mark.parametrize("estado", ["VOLANDO", "ACEPTADO", "RECHAZADO"])
def test_la_base_rechaza_un_estado_fuera_del_contrato(repositorio, sesion_bd, estado):
    id_conductor = sembrar_conductor(sesion_bd)
    guardada = repositorio.guardar(nueva_solicitud(id_conductor))
    sesion_bd.commit()

    with pytest.raises(IntegrityError):
        sesion_bd.execute(
            text("UPDATE solicitud SET estado = :estado WHERE oferta_id = :id"),
            {"estado": estado, "id": guardada.id},
        )
    sesion_bd.rollback()


def test_la_base_rechaza_un_tipo_de_vehiculo_fuera_del_enum(repositorio, sesion_bd):
    id_conductor = sembrar_conductor(sesion_bd)
    guardada = repositorio.guardar(nueva_solicitud(id_conductor))
    sesion_bd.commit()

    with pytest.raises(IntegrityError):
        sesion_bd.execute(
            text("UPDATE solicitud SET tipo_vehiculo = 'CAMION' WHERE oferta_id = :id"),
            {"id": guardada.id},
        )
    sesion_bd.rollback()


@pytest.mark.parametrize(
    "columna, valor",
    [
        ("origen_latitud", 91),
        ("origen_longitud", -181),
        ("destino_latitud", -91),
        ("destino_longitud", 181),
    ],
)
def test_la_base_rechaza_coordenadas_fuera_de_rango(repositorio, sesion_bd, columna, valor):
    id_conductor = sembrar_conductor(sesion_bd)
    guardada = repositorio.guardar(nueva_solicitud(id_conductor))
    sesion_bd.commit()

    with pytest.raises(IntegrityError):
        sesion_bd.execute(
            text(f"UPDATE solicitud SET {columna} = :valor WHERE oferta_id = :id"),
            {"valor": valor, "id": guardada.id},
        )
    sesion_bd.rollback()


def test_ultima_por_conductor_devuelve_la_de_alta_mas_reciente_sin_traer_las_demas(
    repositorio, sesion_bd, fabrica_sesiones
):
    duenio = sembrar_conductor(sesion_bd, "30000001")
    otro = sembrar_conductor(sesion_bd, "30000002")
    repositorio.guardar(nueva_solicitud(duenio))
    sesion_bd.commit()
    ultima = repositorio.guardar(nueva_solicitud(duenio, estado=VENCIDA))
    sesion_bd.commit()
    repositorio.guardar(nueva_solicitud(otro))
    sesion_bd.commit()

    with fabrica_sesiones() as otra_sesion:
        resultado = SqlRepositorioSolicitudes(otra_sesion).ultima_por_conductor(duenio)

    assert resultado is not None
    assert resultado.id == ultima.id


def test_ultima_por_conductor_sin_ofertas_devuelve_none(repositorio):
    assert repositorio.ultima_por_conductor(uuid4()) is None
