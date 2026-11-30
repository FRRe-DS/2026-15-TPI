"""Caso de uso `RecibirOfertas` (POST /solicitudes/ofertas/lotes, contrato 3.0.1).

Firmas bajo prueba:
    RecibirOfertas(uow: UnidadDeTrabajo, reloj: Reloj)
    RecibirOfertas.ejecutar(*, solicitud_id, coords, tipo_vehiculo, ofertas, vence_en)
        -> ResultadoLoteOfertas

M5 envía un lote de ofertas con `oferta_id` propio: M3 las persista con ese id, no
genera el suyo. Un lote se valida completo antes de tocar la unidad de trabajo; si
falla, se hace rollback. Reenviar una oferta con los mismos datos es idempotente;
reenviarla con otros datos es `SolicitudDuplicada`.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from app.aplicacion.casos_de_uso.recibir_ofertas import MAX_OFERTAS, OfertaRecibida, RecibirOfertas
from app.aplicacion.casos_de_uso.resultados import ResultadoLoteOfertas
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.errores import DatosInvalidos, NoEncontrado, SolicitudDuplicada
from app.dominio.solicitud import EstadoSolicitud
from app.dominio.vehiculo import TipoVehiculo

from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 6, 15, 12, 0, tzinfo=UTC)
VENCE_EN = AHORA + timedelta(minutes=5)
SOLICITUD_ID = uuid4()


@pytest.fixture
def uow():
    unidad = UnidadDeTrabajoEnMemoria()
    unidad.conductores.guardar(
        Conductor(
            id=uuid4(),
            dni="30123456",
            nombre="Ana",
            apellido="Perez",
            telefono="3415550001",
            email="ana@example.com",
        )
    )
    unidad.conductores.guardar(
        Conductor(
            id=uuid4(),
            dni="30123457",
            nombre="Beto",
            apellido="Lopez",
            telefono="3415550002",
            email="beto@example.com",
        )
    )
    unidad.commit()
    return unidad


@pytest.fixture
def recibir(uow):
    return RecibirOfertas(uow, RelojFijo(AHORA))


def oferta(uow, indice=0):
    conductores = uow.conductores.listar()
    return OfertaRecibida(oferta_id=uuid4(), conductor_id=conductores[indice].id)


def datos(uow, **cambios):
    valores = {
        "solicitud_id": SOLICITUD_ID,
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "tipo_vehiculo": TipoVehiculo.AUTO,
        "ofertas": [oferta(uow)],
        "vence_en": VENCE_EN,
    }
    valores.update(cambios)
    return valores


def test_recibe_el_lote_y_devuelve_el_resultado(recibir, uow):
    ofertas = [oferta(uow, 0), oferta(uow, 1)]

    resultado = recibir.ejecutar(**datos(uow, ofertas=ofertas))

    assert resultado == ResultadoLoteOfertas(solicitud_id=SOLICITUD_ID, ofertas_recibidas=2)


def test_guarda_cada_oferta_con_el_oferta_id_de_m5(recibir, uow):
    ofertas = [oferta(uow, 0), oferta(uow, 1)]

    recibir.ejecutar(**datos(uow, ofertas=ofertas, tipo_vehiculo=TipoVehiculo.MOTO))

    for oferta_recibida in ofertas:
        guardada = uow.solicitudes.obtener(oferta_recibida.oferta_id)
        assert guardada is not None
        assert isinstance(guardada.id, UUID)
        assert guardada.id == oferta_recibida.oferta_id
        assert guardada.solicitud_id == SOLICITUD_ID
        assert guardada.id_conductor == oferta_recibida.conductor_id
        assert guardada.tipo_vehiculo is TipoVehiculo.MOTO
        assert guardada.origen_latitud == -34.6037
        assert guardada.origen_longitud == -58.3816
        assert guardada.destino_latitud == -34.6038
        assert guardada.destino_longitud == -58.3817
        assert guardada.vence_en == VENCE_EN
        assert guardada.estado is EstadoSolicitud.PENDIENTE


def test_el_resultado_cuenta_todas_las_ofertas_del_lote(recibir, uow):
    primeras = [oferta(uow, 0), oferta(uow, 1)]

    recibir.ejecutar(**datos(uow, ofertas=primeras))
    resultado = recibir.ejecutar(**datos(uow, ofertas=primeras))

    assert resultado.ofertas_recibidas == 2
    assert len(uow.solicitudes.listar_por_conductor(primeras[0].conductor_id)) == 1
    assert len(uow.solicitudes.listar_por_conductor(primeras[1].conductor_id)) == 1


@pytest.mark.parametrize(
    "cantidad",
    [0, MAX_OFERTAS + 1],
    ids=["lote-vacio", "demasiadas-ofertas"],
)
def test_el_lote_debe_tener_entre_1_y_50_ofertas(recibir, uow, cantidad):
    ofertas = [OfertaRecibida(oferta_id=uuid4(), conductor_id=uuid4()) for _ in range(cantidad)]

    with pytest.raises(DatosInvalidos):
        recibir.ejecutar(**datos(uow, ofertas=ofertas))


def test_no_pueden_repetirse_oferta_ids_ni_conductores(recibir, uow):
    primero = oferta(uow, 0)

    with pytest.raises(DatosInvalidos, match="oferta_id"):
        recibir.ejecutar(**datos(uow, ofertas=[primero, primero]))

    with pytest.raises(DatosInvalidos, match="conductores"):
        recibir.ejecutar(
            **datos(
                uow,
                ofertas=[
                    OfertaRecibida(oferta_id=uuid4(), conductor_id=primero.conductor_id),
                    OfertaRecibida(oferta_id=uuid4(), conductor_id=primero.conductor_id),
                ],
            )
        )


@pytest.mark.parametrize(
    "cambio",
    [
        {"origen_latitud": 91},
        {"origen_latitud": -91},
        {"origen_longitud": 181},
        {"origen_longitud": -181},
        {"destino_latitud": 90.1},
        {"destino_longitud": -180.1},
        {"vence_en": VENCE_EN.replace(tzinfo=None)},
    ],
    ids=[
        "latitud-origen-alta",
        "latitud-origen-baja",
        "longitud-origen-alta",
        "longitud-origen-baja",
        "latitud-destino",
        "longitud-destino",
        "vence-sin-zona",
    ],
)
def test_datos_del_lote_fuera_de_rango_son_invalidos(recibir, uow, cambio):
    with pytest.raises(DatosInvalidos):
        recibir.ejecutar(**datos(uow, **cambio))


def test_solicitud_id_debe_ser_uuid(recibir, uow):
    with pytest.raises(DatosInvalidos, match="solicitud_id"):
        recibir.ejecutar(**datos(uow, solicitud_id="no-es-un-uuid"))


def test_un_conductor_inexistente_no_guarda_ninguna_oferta(recibir, uow):
    valida = oferta(uow, 0)
    inexistente = OfertaRecibida(oferta_id=uuid4(), conductor_id=uuid4())

    with pytest.raises(NoEncontrado):
        recibir.ejecutar(**datos(uow, ofertas=[valida, inexistente]))

    assert uow.solicitudes.obtener(valida.oferta_id) is None


def test_oferta_repetida_con_otros_datos_lanza_conflicto_y_hace_rollback(recibir, uow):
    primera = oferta(uow, 0)
    segunda = oferta(uow, 1)
    recibir.ejecutar(**datos(uow, ofertas=[primera]))

    with pytest.raises(SolicitudDuplicada):
        recibir.ejecutar(
            **datos(
                uow,
                ofertas=[primera, segunda],
                destino_latitud=-35.0,
            )
        )

    assert uow.solicitudes.obtener(primera.oferta_id) is not None
    assert uow.solicitudes.obtener(segunda.oferta_id) is None


def test_reenviar_una_oferta_identica_no_altera_lo_guardado(recibir, uow):
    oferta_recibida = oferta(uow, 0)
    recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))
    original = uow.solicitudes.obtener(oferta_recibida.oferta_id)
    estado_original = original.estado
    id_original = original.id

    recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))

    actual = uow.solicitudes.obtener(oferta_recibida.oferta_id)
    assert actual is not None
    assert actual.id == id_original
    assert actual.estado is estado_original
    assert len(uow.solicitudes.listar_por_conductor(oferta_recibida.conductor_id)) == 1


def test_reenvio_identico_puede_llegar_despues_del_vencimiento(uow):
    oferta_recibida = oferta(uow, 0)
    recibir = RecibirOfertas(uow, RelojFijo(AHORA))
    recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))

    recibir_despues = RecibirOfertas(uow, RelojFijo(VENCE_EN + timedelta(seconds=1)))
    resultado = recibir_despues.ejecutar(**datos(uow, ofertas=[oferta_recibida]))

    assert resultado.ofertas_recibidas == 1
    assert uow.solicitudes.obtener(oferta_recibida.oferta_id) is not None


def test_una_oferta_nueva_no_puede_vencer_antes_de_ahora(recibir, uow):
    oferta_recibida = oferta(uow, 0)

    with pytest.raises(DatosInvalidos, match="vence_en"):
        recibir.ejecutar(
            **datos(uow, ofertas=[oferta_recibida], vence_en=AHORA - timedelta(seconds=1))
        )

    assert uow.solicitudes.obtener(oferta_recibida.oferta_id) is None


def test_un_lote_mixto_guarda_solo_las_ofertas_nuevas(recibir, uow):
    existente = oferta(uow, 0)
    nueva = oferta(uow, 1)
    recibir.ejecutar(**datos(uow, ofertas=[existente]))

    resultado = recibir.ejecutar(**datos(uow, ofertas=[existente, nueva]))

    assert resultado.ofertas_recibidas == 2
    assert uow.solicitudes.obtener(nueva.oferta_id) is not None
    assert len(uow.solicitudes.listar_por_conductor(existente.conductor_id)) == 1


def test_no_exige_que_el_conductor_este_disponible_ni_habilitado(recibir, uow):
    conductor = uow.conductores.listar()[0]

    assert conductor.estado is not EstadoConductor.DISPONIBLE
    resultado = recibir.ejecutar(**datos(uow, ofertas=[oferta(uow, 0)]))

    assert resultado.ofertas_recibidas == 1


def _perder_la_carrera(uow, monkeypatch, ganadora):
    """Simula que otro lote guardó la oferta entre la lectura y la inserción."""
    original_obtener = uow.solicitudes.obtener
    lecturas = []

    def obtener(oferta_id):
        lecturas.append(oferta_id)
        return None if len(lecturas) == 1 else original_obtener(oferta_id)

    def guardar(solicitud):
        raise SolicitudDuplicada("Ya existe una oferta con ese oferta_id")

    monkeypatch.setattr(uow.solicitudes, "obtener", obtener)
    monkeypatch.setattr(uow.solicitudes, "guardar", guardar)
    uow.solicitudes._estado.solicitudes[ganadora.id] = ganadora


def test_si_otro_lote_identico_gana_la_carrera_responde_como_reenvio(recibir, uow, monkeypatch):
    oferta_recibida = oferta(uow, 0)
    recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))
    ganadora = uow.solicitudes.obtener(oferta_recibida.oferta_id)
    _perder_la_carrera(uow, monkeypatch, ganadora)

    resultado = recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))

    assert resultado.ofertas_recibidas == 1


def test_si_otro_lote_con_otros_datos_gana_la_carrera_hay_conflicto(recibir, uow, monkeypatch):
    oferta_recibida = oferta(uow, 0)
    recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida], destino_latitud=-35.0))
    ganadora = uow.solicitudes.obtener(oferta_recibida.oferta_id)
    _perder_la_carrera(uow, monkeypatch, ganadora)

    with pytest.raises(SolicitudDuplicada):
        recibir.ejecutar(**datos(uow, ofertas=[oferta_recibida]))
