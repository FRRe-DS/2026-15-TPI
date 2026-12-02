"""Del aceptar un viaje a llegar al destino, contra PostgreSQL.

El conductor recibe una oferta, pasa a OCUPADO con su destino y la ubicación simulada se acerca
paso a paso; cada paso deja su aviso de ubicación para M4 en la misma transacción.
"""

import random
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.aplicacion.casos_de_uso.actualizar_estado_conductor import ActualizarEstadoConductor
from app.aplicacion.casos_de_uso.mover_conductores import MoverConductores
from app.dominio.aviso_m4 import EstadoAviso, TipoAviso
from app.dominio.conductor import EstadoConductor
from app.dominio.movimiento import Punto, distancia_metros
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.db.modelos import Solicitud as SolicitudOrm
from app.infraestructura.repositorios.sql_unidad_de_trabajo import SqlUnidadDeTrabajo

from tests.unitarios.fakes.reloj_fijo import RelojFijo

pytestmark = pytest.mark.integration

AHORA = datetime(2026, 12, 1, 15, 4, 5, tzinfo=UTC)
ORIGEN = Punto(-27.4511, -58.9867)
DESTINO = Punto(-27.4311, -58.9667)
PASO_DE_VIAJE = 50 / 3.6 * 5


def _sembrar_conductor_con_oferta(fabrica_sesiones):
    with fabrica_sesiones() as sesion:
        conductor = ConductorOrm(
            dni="30123456",
            nombre="Ana",
            apellido="Perez",
            telefono="+54 379 4000000",
            email="ana@example.com",
            estado="DISPONIBLE",
            latitud=ORIGEN.latitud,
            longitud=ORIGEN.longitud,
            fecha_act_ubic=AHORA - timedelta(seconds=5),
        )
        sesion.add(conductor)
        sesion.flush()
        sesion.add(
            SolicitudOrm(
                solicitud_id=uuid4(),
                id_conductor=conductor.id_conductor,
                tipo_vehiculo="AUTO",
                origen_latitud=ORIGEN.latitud,
                origen_longitud=ORIGEN.longitud,
                destino_latitud=DESTINO.latitud,
                destino_longitud=DESTINO.longitud,
                vence_en=AHORA + timedelta(minutes=5),
            )
        )
        sesion.commit()
        return conductor.id_conductor


def _leer(fabrica_sesiones, id_conductor):
    with SqlUnidadDeTrabajo(fabrica_sesiones) as uow:
        return uow.conductores.obtener(id_conductor), uow.avisos_m4.listar_por_conductor(
            id_conductor
        )


def test_el_conductor_ocupado_se_acerca_a_su_destino_y_deja_el_aviso(
    fabrica_sesiones, sesion_bd
) -> None:
    id_conductor = _sembrar_conductor_con_oferta(fabrica_sesiones)
    reloj = RelojFijo(AHORA)
    ActualizarEstadoConductor(
        SqlUnidadDeTrabajo(fabrica_sesiones),
        reloj,
        latitud_simulada=ORIGEN.latitud,
        longitud_simulada=ORIGEN.longitud,
        avisar_a_m4=True,
    ).ejecutar(id_conductor=id_conductor, estado=EstadoConductor.OCUPADO)
    mover = MoverConductores(
        SqlUnidadDeTrabajo(fabrica_sesiones),
        reloj,
        random.Random(1),
        intervalo=timedelta(seconds=5),
        velocidad_merodeo_kmh=15,
        velocidad_viaje_kmh=50,
        avisar_a_m4=True,
    )

    assert mover.ejecutar() == 1

    conductor, avisos = _leer(fabrica_sesiones, id_conductor)
    assert (conductor.destino_latitud, conductor.destino_longitud) == (
        DESTINO.latitud,
        DESTINO.longitud,
    )
    assert distancia_metros(ORIGEN, Punto(conductor.latitud, conductor.longitud)) == pytest.approx(
        PASO_DE_VIAJE, rel=0.01
    )
    assert conductor.fecha_act_ubic == AHORA
    [aviso] = [a for a in avisos if a.tipo is TipoAviso.UBICACION]
    assert aviso.estado is EstadoAviso.PENDIENTE
    assert aviso.contenido["latitud"] == conductor.latitud


def test_con_el_tiempo_llega_al_destino_y_alli_se_queda(fabrica_sesiones, sesion_bd) -> None:
    id_conductor = _sembrar_conductor_con_oferta(fabrica_sesiones)
    reloj = RelojFijo(AHORA)
    ActualizarEstadoConductor(
        SqlUnidadDeTrabajo(fabrica_sesiones),
        reloj,
        latitud_simulada=ORIGEN.latitud,
        longitud_simulada=ORIGEN.longitud,
    ).ejecutar(id_conductor=id_conductor, estado=EstadoConductor.OCUPADO)
    mover = MoverConductores(
        SqlUnidadDeTrabajo(fabrica_sesiones),
        reloj,
        random.Random(1),
        intervalo=timedelta(seconds=5),
        velocidad_merodeo_kmh=15,
        velocidad_viaje_kmh=50,
        avisar_a_m4=False,
    )

    pasos = 0
    while True:
        assert mover.ejecutar() == 1
        pasos += 1
        conductor, _ = _leer(fabrica_sesiones, id_conductor)
        if Punto(conductor.latitud, conductor.longitud) == DESTINO:
            break
        assert pasos < 100, "no llegó al destino"
        reloj.avanzar(segundos=5)

    # Unos 3 km a 50 km/h son unos 43 pasos de 5 s.
    assert 30 < pasos < 60
    reloj.avanzar(segundos=5)
    assert mover.ejecutar() == 1
    conductor, _ = _leer(fabrica_sesiones, id_conductor)
    assert Punto(conductor.latitud, conductor.longitud) == DESTINO
