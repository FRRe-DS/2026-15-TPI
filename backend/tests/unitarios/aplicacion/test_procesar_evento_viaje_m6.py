from datetime import UTC, datetime
from uuid import uuid4

import pytest
from app.aplicacion.casos_de_uso.procesar_evento_viaje_m6 import ProcesarEventoViajeM6
from app.dominio.aviso_m4 import TipoAviso
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.evento_viaje_m6 import EventoViajeM6, TipoEventoViajeM6
from app.dominio.habilitacion import EstadoHabilitacion
from app.dominio.vehiculo import TipoServicio, TipoVehiculo, Vehiculo

from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)


def _conductor(*, estado=EstadoConductor.DISPONIBLE, id_viaje_activo=None):
    c = Conductor.crear(
        dni="30123456",
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
    )
    c.habilitacion = EstadoHabilitacion.APROBADA
    c.estado = estado
    c.id_viaje_activo = id_viaje_activo
    return c


def _vehiculo_activo(uow, conductor):
    v = Vehiculo.crear(
        tipo=TipoVehiculo.AUTO,
        patente="AB123CD",
        marca="Toyota",
        modelo="Etios",
        anio=2019,
        tipos_servicio=[TipoServicio.PASAJEROS],
    )
    v.id_conductor = conductor.id
    v.habilitacion = EstadoHabilitacion.APROBADA
    guardado = uow.vehiculos.guardar(v)
    conductor.id_vehiculo_activo = guardado.id
    uow.conductores.guardar(conductor)
    uow.commit()
    return guardado


def _evento(tipo, *, event_id=None, trip_id=None, driver_id=None, request_id=None):
    return EventoViajeM6(
        event_id=event_id or uuid4(),
        tipo=tipo,
        ocurrido_en=AHORA,
        trip_id=trip_id or uuid4(),
        request_id=request_id or uuid4(),
        driver_id=driver_id,
        client_id=uuid4(),
        vehicle_id=uuid4(),
        vehicle_type="AUTO",
        reservation_id=uuid4(),
        payload={},
    )


def test_trip_created_guarda_viaje_activo_del_conductor():
    uow = UnidadDeTrabajoEnMemoria()
    conductor = uow.conductores.guardar(_conductor())
    uow.commit()
    caso = ProcesarEventoViajeM6(uow, RelojFijo(AHORA))
    trip_id = uuid4()
    request_id = uuid4()

    resultado = caso.ejecutar(
        _evento(
            TipoEventoViajeM6.TRIP_CREATED,
            trip_id=trip_id,
            driver_id=conductor.id,
            request_id=request_id,
        )
    )

    guardado = uow.conductores.obtener(conductor.id)
    assert resultado.aplicado is True
    assert resultado.duplicado is False
    assert guardado.id_viaje_activo == trip_id
    assert guardado.solicitud_viaje_activo == request_id


def test_trip_completed_del_viaje_activo_pasa_a_disponible_una_sola_vez_y_avisa_m4():
    uow = UnidadDeTrabajoEnMemoria()
    trip_id = uuid4()
    conductor = uow.conductores.guardar(
        _conductor(estado=EstadoConductor.OCUPADO, id_viaje_activo=trip_id)
    )
    conductor.fijar_destino(-27.45, -58.98)
    uow.conductores.guardar(conductor)
    uow.commit()
    _vehiculo_activo(uow, conductor)
    caso = ProcesarEventoViajeM6(uow, RelojFijo(AHORA), avisar_a_m4=True)
    evento = _evento(TipoEventoViajeM6.TRIP_COMPLETED, trip_id=trip_id, driver_id=conductor.id)

    r1 = caso.ejecutar(evento)
    r2 = caso.ejecutar(evento)

    guardado = uow.conductores.obtener(conductor.id)
    avisos = uow.avisos_m4.listar_por_conductor(conductor.id)
    assert r1.aplicado is True and r1.duplicado is False
    assert r2.aplicado is False and r2.duplicado is True
    assert guardado.estado is EstadoConductor.DISPONIBLE
    assert guardado.id_viaje_activo is None
    assert guardado.tiene_destino is False
    assert [a.tipo for a in avisos] == [TipoAviso.ESTADO_OPERATIVO]


def test_trip_cancelled_de_otro_viaje_se_ignora():
    uow = UnidadDeTrabajoEnMemoria()
    conductor = uow.conductores.guardar(
        _conductor(estado=EstadoConductor.OCUPADO, id_viaje_activo=uuid4())
    )
    uow.commit()
    caso = ProcesarEventoViajeM6(uow, RelojFijo(AHORA))

    resultado = caso.ejecutar(
        _evento(TipoEventoViajeM6.TRIP_CANCELLED, trip_id=uuid4(), driver_id=conductor.id)
    )

    guardado = uow.conductores.obtener(conductor.id)
    assert resultado.aplicado is False
    assert resultado.ignorado is True
    assert guardado.estado is EstadoConductor.OCUPADO
    assert guardado.id_viaje_activo is not None


def test_trip_cancelled_del_viaje_activo_vuelve_a_disponible_y_limpia_destino():
    uow = UnidadDeTrabajoEnMemoria()
    trip_id = uuid4()
    conductor = uow.conductores.guardar(
        _conductor(estado=EstadoConductor.OCUPADO, id_viaje_activo=trip_id)
    )
    conductor.fijar_destino(-27.45, -58.98)
    uow.conductores.guardar(conductor)
    uow.commit()
    _vehiculo_activo(uow, conductor)
    caso = ProcesarEventoViajeM6(uow, RelojFijo(AHORA), avisar_a_m4=True)

    evento = _evento(TipoEventoViajeM6.TRIP_CANCELLED, trip_id=trip_id, driver_id=conductor.id)
    r1 = caso.ejecutar(evento)
    r2 = caso.ejecutar(evento)

    guardado = uow.conductores.obtener(conductor.id)
    avisos = uow.avisos_m4.listar_por_conductor(conductor.id)
    assert r1.aplicado is True and r1.duplicado is False
    assert r2.duplicado is True
    assert guardado.estado is EstadoConductor.DISPONIBLE
    assert guardado.id_viaje_activo is None
    assert guardado.tiene_destino is False
    assert [a.tipo for a in avisos] == [TipoAviso.ESTADO_OPERATIVO]


def _cerrar_viaje(uow, conductor, tipo=TipoEventoViajeM6.TRIP_CANCELLED):
    caso = ProcesarEventoViajeM6(uow, RelojFijo(AHORA), avisar_a_m4=True)
    return caso.ejecutar(_evento(tipo, trip_id=conductor.id_viaje_activo, driver_id=conductor.id))


@pytest.mark.parametrize("sin", ["habilitacion_conductor", "habilitacion_vehiculo", "vehiculo"])
def test_cierre_de_un_ocupado_que_no_puede_estar_disponible_lo_deja_conectado(sin):
    uow = UnidadDeTrabajoEnMemoria()
    conductor = uow.conductores.guardar(
        _conductor(estado=EstadoConductor.OCUPADO, id_viaje_activo=uuid4())
    )
    uow.commit()
    if sin != "vehiculo":
        vehiculo = _vehiculo_activo(uow, conductor)
        if sin == "habilitacion_vehiculo":
            vehiculo.habilitacion = EstadoHabilitacion.SUSPENDIDA
            uow.vehiculos.guardar(vehiculo)
    if sin == "habilitacion_conductor":
        conductor.habilitacion = EstadoHabilitacion.SUSPENDIDA
        uow.conductores.guardar(conductor)
    uow.commit()

    resultado = _cerrar_viaje(uow, conductor)

    guardado = uow.conductores.obtener(conductor.id)
    avisos = uow.avisos_m4.listar_por_conductor(conductor.id)
    assert resultado.aplicado is True
    assert guardado.estado is EstadoConductor.CONECTADO
    assert guardado.fecha_ultimo_cambio_estado == AHORA
    assert guardado.id_viaje_activo is None
    assert [a.tipo for a in avisos] == [TipoAviso.ESTADO_OPERATIVO]


@pytest.mark.parametrize(
    "estado",
    [EstadoConductor.DESCONECTADO, EstadoConductor.CONECTADO, EstadoConductor.DISPONIBLE],
)
@pytest.mark.parametrize(
    "tipo", [TipoEventoViajeM6.TRIP_COMPLETED, TipoEventoViajeM6.TRIP_CANCELLED]
)
def test_cierre_de_un_conductor_que_no_esta_ocupado_no_cambia_su_estado(estado, tipo):
    uow = UnidadDeTrabajoEnMemoria()
    conductor = uow.conductores.guardar(_conductor(estado=estado, id_viaje_activo=uuid4()))
    conductor.fijar_destino(-27.45, -58.98)
    uow.conductores.guardar(conductor)
    uow.commit()
    _vehiculo_activo(uow, conductor)

    _cerrar_viaje(uow, conductor, tipo)

    guardado = uow.conductores.obtener(conductor.id)
    assert guardado.estado is estado
    assert guardado.id_viaje_activo is None
    assert guardado.tiene_destino is False
    assert uow.avisos_m4.listar_por_conductor(conductor.id) == []
