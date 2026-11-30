"""Oferta de viaje recibida desde M5 (contrato 3.0.0).

Firmas bajo prueba:
    Solicitud(solicitud_id, id_conductor, tipo_vehiculo, orig*, dest*, vence_en,
              id=None, estado=PENDIENTE, fecha_alta=None)
    solicitud.estado_efectivo(ahora) -> EstadoSolicitud
    solicitud.mismos_datos(otra) -> bool

`PENDIENTE` vence cuando `ahora > vence_en` (la igualdad sigue vigente). M3 guarda la
oferta pero no registra la decisión del conductor: no existen `respuesta`, `hora_rta`
ni `id_viaje`. `mismos_datos` compara la oferta con el lote reenviado por M5 e ignora
el `id` local, el estado y la fecha de alta.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoVehiculo
from app.infraestructura.db.ids import id_uuid_legacy

AHORA = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)
VENCE_EN = AHORA + timedelta(minutes=5)
DESPUES_DEL_VENCIMIENTO = VENCE_EN + timedelta(seconds=1)
ANTES_DEL_VENCIMIENTO = VENCE_EN - timedelta(seconds=1)
ID_CONDUCTOR = id_uuid_legacy("conductor", 1)
SOLICITUD_ID = uuid4()
OTRA_SOLICITUD_ID = uuid4()


def crear(**cambios):
    datos = {
        "solicitud_id": SOLICITUD_ID,
        "id_conductor": ID_CONDUCTOR,
        "tipo_vehiculo": TipoVehiculo.AUTO,
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "vence_en": VENCE_EN,
    }
    datos.update(cambios)
    return Solicitud(**datos)


def test_enum_de_estados_de_solicitud():
    assert [estado.value for estado in EstadoSolicitud] == ["PENDIENTE", "VENCIDA"]


def test_solicitud_nueva_queda_pendiente_y_sin_id_local():
    solicitud = crear()

    assert solicitud.estado is EstadoSolicitud.PENDIENTE
    assert solicitud.id is None
    assert solicitud.fecha_alta is None
    assert isinstance(solicitud.solicitud_id, UUID)
    assert isinstance(solicitud.id_conductor, UUID)


@pytest.mark.parametrize(
    ("ahora", "estado_esperado"),
    [
        (ANTES_DEL_VENCIMIENTO, EstadoSolicitud.PENDIENTE),
        (VENCE_EN, EstadoSolicitud.PENDIENTE),
        (DESPUES_DEL_VENCIMIENTO, EstadoSolicitud.VENCIDA),
    ],
    ids=["antes", "justo-en-el-limite", "despues"],
)
def test_estado_efectivo_de_una_pendiente_depende_de_ahora(ahora, estado_esperado):
    assert crear().estado_efectivo(ahora) is estado_esperado


def test_estado_efectivo_no_cambia_una_oferta_ya_vencida():
    solicitud = crear(estado=EstadoSolicitud.VENCIDA)

    assert solicitud.estado_efectivo(DESPUES_DEL_VENCIMIENTO) is EstadoSolicitud.VENCIDA


def test_calcular_el_estado_efectivo_no_modifica_la_oferta_guardada():
    solicitud = crear()

    solicitud.estado_efectivo(DESPUES_DEL_VENCIMIENTO)

    assert solicitud.estado is EstadoSolicitud.PENDIENTE


@pytest.mark.parametrize(
    "cambio",
    [
        {"solicitud_id": OTRA_SOLICITUD_ID},
        {"id_conductor": id_uuid_legacy("conductor", 2)},
        {"tipo_vehiculo": TipoVehiculo.MOTO},
        {"origen_latitud": -34.0},
        {"origen_longitud": -58.0},
        {"destino_latitud": -34.1},
        {"destino_longitud": -58.1},
        {"vence_en": VENCE_EN + timedelta(minutes=1)},
    ],
    ids=[
        "solicitud_id",
        "id_conductor",
        "tipo_vehiculo",
        "origen_latitud",
        "origen_longitud",
        "destino_latitud",
        "destino_longitud",
        "vence_en",
    ],
)
def test_mismos_datos_detecta_cualquier_cambio_del_lote(cambio):
    original = crear()

    assert not original.mismos_datos(crear(**cambio))


def test_mismos_datos_ignora_el_id_local_el_estado_y_la_fecha_de_alta():
    original = crear(id=uuid4(), estado=EstadoSolicitud.PENDIENTE, fecha_alta=AHORA)
    reenviada = crear(
        id=uuid4(), estado=EstadoSolicitud.VENCIDA, fecha_alta=DESPUES_DEL_VENCIMIENTO
    )

    assert original.mismos_datos(reenviada)
