"""Contrato de los fakes en memoria que usan los tests de los casos de uso.

Los fakes se comportan como los repositorios SQL (T034-T039) frente a los puertos:
- Punto de entrada: `UnidadDeTrabajoEnMemoria()`, que expone `conductores`, `vehiculos`,
  `documentos`, `habilitaciones`, `solicitudes`, `calificaciones` y `documentos_vehiculo`.
  Todos comparten el mismo estado, asi que `conductores.listar(tipo_vehiculo=...)` ve los
  vehiculos guardados en `vehiculos`.
- Los repositorios funcionan con o sin `with uow:`.
- `guardar` es un alta si la entidad no tiene id y una actualizacion si ya lo tiene
  (los casos de uso cambian el estado de habilitacion y vuelven a llamar a `guardar`).
- El vehiculo se asocia a su conductor con `vehiculo.id_conductor` antes de `guardar`.
- Transaccion: el estado confirmado arranca vacio; `commit()` confirma el estado actual;
  `rollback()` y salir del `with` sin `commit()` (o con una excepcion) vuelven al ultimo
  estado confirmado, como hace la base.
- `RelojFijo(ahora)` devuelve siempre ese instante hasta que se lo avanza.
"""

from datetime import UTC, date, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.repositorio_calificaciones import RepositorioCalificaciones
from app.aplicacion.puertos.repositorio_conductores import RepositorioConductores
from app.aplicacion.puertos.repositorio_documentos import RepositorioDocumentos
from app.aplicacion.puertos.repositorio_documentos_vehiculo import (
    RepositorioDocumentosVehiculo,
)
from app.aplicacion.puertos.repositorio_habilitaciones import (
    RepositorioHabilitaciones,
)
from app.aplicacion.puertos.repositorio_solicitudes import RepositorioSolicitudes
from app.aplicacion.puertos.repositorio_vehiculos import RepositorioVehiculos
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.calificacion import Calificacion, CalificacionCliente
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.documento import Documento, TipoDocumento
from app.dominio.documento_vehiculo import DocumentoVehiculo, TipoDocumentoVehiculo
from app.dominio.errores import CalificacionDuplicada, DniDuplicado, PatenteDuplicada
from app.dominio.habilitacion import (
    AccionHabilitacion,
    EstadoHabilitacion,
    EventoHabilitacion,
)
from app.dominio.solicitud import EstadoSolicitud, Solicitud
from app.dominio.vehiculo import TipoServicio, TipoVehiculo, Vehiculo
from app.infraestructura.db.ids import id_uuid_legacy

from tests.unitarios.fakes.reloj_fijo import RelojFijo
from tests.unitarios.fakes.repositorios_en_memoria import UnidadDeTrabajoEnMemoria

AHORA = datetime(2026, 6, 15, 23, 30, tzinfo=UTC)
C1 = id_uuid_legacy("conductor", 1)
C2 = id_uuid_legacy("conductor", 2)
V1 = id_uuid_legacy("vehiculo", 1)
V2 = id_uuid_legacy("vehiculo", 2)
ID_AUSENTE = uuid4()


@pytest.fixture
def uow():
    return UnidadDeTrabajoEnMemoria()


def nuevo_conductor(dni="30123456", **estado):
    conductor = Conductor.crear(
        dni=dni,
        nombre="Ana",
        apellido="Perez",
        telefono="+54 379 4000000",
        email="ana@example.com",
    )
    for atributo, valor in estado.items():
        setattr(conductor, atributo, valor)
    return conductor


def nuevo_vehiculo(id_conductor, patente="AB123CD", tipo=TipoVehiculo.AUTO, **estado):
    vehiculo = Vehiculo.crear(
        tipo=tipo,
        patente=patente,
        marca="Toyota",
        modelo="Etios",
        anio=2019,
        tipos_servicio=[TipoServicio.PASAJEROS],
    )
    vehiculo.id_conductor = id_conductor
    for atributo, valor in estado.items():
        setattr(vehiculo, atributo, valor)
    return vehiculo


def nueva_licencia(numero="LIC-1"):
    return Documento.crear(
        tipo=TipoDocumento.LICENCIA,
        numero=numero,
        categoria="B1",
        fecha_emision=date(2024, 1, 10),
        fecha_vencimiento=date(2029, 1, 10),
        url_archivo="https://almacen.example.com/licencias/lic.pdf",
    )


def nuevo_evento(motivo="Documentacion revisada"):
    return EventoHabilitacion(
        accion=AccionHabilitacion.APROBAR,
        estado_anterior=EstadoHabilitacion.PENDIENTE,
        estado_nuevo=EstadoHabilitacion.APROBADA,
        motivo=motivo,
        id_operador=C1,
        fecha=AHORA,
    )


def nueva_solicitud(id_conductor, oferta_id=None):
    return Solicitud(
        id=oferta_id or uuid4(),
        solicitud_id=uuid4(),
        id_conductor=id_conductor,
        tipo_vehiculo=TipoVehiculo.AUTO,
        origen_latitud=-34.6037,
        origen_longitud=-58.3816,
        destino_latitud=-34.6038,
        destino_longitud=-58.3817,
        vence_en=AHORA + timedelta(minutes=2),
    )


def nueva_calificacion(id_conductor, id_viaje=None, puntaje=5):
    return Calificacion(
        id=uuid4(),
        id_conductor=id_conductor,
        id_viaje=id_viaje or uuid4(),
        puntaje=puntaje,
        fecha=AHORA,
    )


def nueva_calificacion_cliente(id_conductor, id_viaje=None, puntaje_cli=4):
    return CalificacionCliente(
        id=uuid4(),
        id_conductor=id_conductor,
        id_viaje=id_viaje or uuid4(),
        id_cliente=uuid4(),
        puntaje_cli=puntaje_cli,
        comentario_cli="Puntual y amable.",
        fecha=AHORA,
    )


def nuevo_documento_vehiculo(numero="SEG-1", tipo=TipoDocumentoVehiculo.SEGURO):
    return DocumentoVehiculo.crear(
        tipo=tipo,
        numero=numero,
        entidad_emisora="Seguros del Litoral",
        fecha_emision=date(2026, 1, 10),
        fecha_vencimiento=date(2027, 1, 10),
        url_archivo="https://almacen.example.com/vehiculos/seguro.pdf",
    )


def dnis(conductores):
    return [conductor.dni for conductor in conductores]


def patentes(vehiculos):
    return [vehiculo.patente for vehiculo in vehiculos]


# --- La unidad de trabajo expone repositorios que implementan los puertos ---


def test_la_unidad_de_trabajo_expone_repositorios_que_implementan_los_puertos(uow):
    assert isinstance(uow, UnidadDeTrabajo)
    assert isinstance(uow.conductores, RepositorioConductores)
    assert isinstance(uow.vehiculos, RepositorioVehiculos)
    assert isinstance(uow.documentos, RepositorioDocumentos)
    assert isinstance(uow.habilitaciones, RepositorioHabilitaciones)
    assert isinstance(uow.solicitudes, RepositorioSolicitudes)
    assert isinstance(uow.calificaciones, RepositorioCalificaciones)
    assert isinstance(uow.documentos_vehiculo, RepositorioDocumentosVehiculo)


def test_entrar_al_with_devuelve_la_misma_unidad_de_trabajo(uow):
    with uow as unidad:
        assert unidad is uow


# --- Conductores ---


def test_guardar_conductor_asigna_un_uuid(uow):
    primero = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    segundo = uow.conductores.guardar(nuevo_conductor(dni="30000002"))

    assert primero.id is not None
    assert isinstance(segundo.id, UUID) and segundo.id != primero.id


def test_guardar_conductor_nuevo_le_asigna_fecha_de_alta_como_hace_la_base(uow):
    guardado = uow.conductores.guardar(nuevo_conductor(dni="30000001"))

    assert guardado.fecha_alta is not None


def test_guardar_conductor_nuevo_respeta_la_fecha_de_alta_que_ya_trae(uow):
    guardado = uow.conductores.guardar(nuevo_conductor(dni="30000001", fecha_alta=AHORA))

    assert guardado.fecha_alta == AHORA


def test_guardar_de_nuevo_un_conductor_existente_no_cambia_su_fecha_de_alta(uow):
    conductor = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    fecha_de_alta_original = conductor.fecha_alta

    uow.conductores.guardar(conductor)

    assert uow.conductores.obtener(conductor.id).fecha_alta == fecha_de_alta_original


def test_obtener_conductor_devuelve_el_guardado(uow):
    guardado = uow.conductores.guardar(nuevo_conductor(dni="30000001"))

    assert uow.conductores.obtener(guardado.id).dni == "30000001"


def test_obtener_conductor_inexistente_devuelve_none(uow):
    assert uow.conductores.obtener(ID_AUSENTE) is None


def test_guardar_conductor_con_dni_existente_lanza_dni_duplicado(uow):
    uow.conductores.guardar(nuevo_conductor(dni="30000001"))

    with pytest.raises(DniDuplicado):
        uow.conductores.guardar(nuevo_conductor(dni="30000001"))


def test_guardar_de_nuevo_un_conductor_existente_lo_actualiza_sin_duplicar(uow):
    conductor = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    conductor.habilitacion = EstadoHabilitacion.APROBADA

    actualizado = uow.conductores.guardar(conductor)

    assert actualizado.id == conductor.id
    assert uow.conductores.obtener(conductor.id).habilitacion is (EstadoHabilitacion.APROBADA)
    assert len(uow.conductores.listar()) == 1


def test_listar_conductores_sin_filtros_devuelve_todos_en_orden_de_alta(uow):
    for dni in ("30000001", "30000002", "30000003"):
        uow.conductores.guardar(nuevo_conductor(dni=dni))

    assert dnis(uow.conductores.listar()) == ["30000001", "30000002", "30000003"]


def test_listar_conductores_habilitado_verdadero_devuelve_solo_los_aprobados(uow):
    uow.conductores.guardar(
        nuevo_conductor(dni="30000001", habilitacion=EstadoHabilitacion.APROBADA)
    )
    for dni, estado in [
        ("30000002", EstadoHabilitacion.PENDIENTE),
        ("30000003", EstadoHabilitacion.OBSERVADA),
        ("30000004", EstadoHabilitacion.SUSPENDIDA),
        ("30000005", EstadoHabilitacion.RECHAZADA),
    ]:
        uow.conductores.guardar(nuevo_conductor(dni=dni, habilitacion=estado))

    assert dnis(uow.conductores.listar(habilitado=True)) == ["30000001"]


def test_listar_conductores_habilitado_falso_devuelve_los_que_no_estan_aprobados(uow):
    uow.conductores.guardar(
        nuevo_conductor(dni="30000001", habilitacion=EstadoHabilitacion.APROBADA)
    )
    for dni, estado in [
        ("30000002", EstadoHabilitacion.PENDIENTE),
        ("30000003", EstadoHabilitacion.OBSERVADA),
        ("30000004", EstadoHabilitacion.SUSPENDIDA),
        ("30000005", EstadoHabilitacion.RECHAZADA),
    ]:
        uow.conductores.guardar(nuevo_conductor(dni=dni, habilitacion=estado))

    assert dnis(uow.conductores.listar(habilitado=False)) == [
        "30000002",
        "30000003",
        "30000004",
        "30000005",
    ]


@pytest.mark.parametrize(
    ("estado", "dnis_esperados"),
    [
        (EstadoConductor.DESCONECTADO, ["30000001"]),
        (EstadoConductor.CONECTADO, ["30000002"]),
        (EstadoConductor.DISPONIBLE, ["30000003"]),
        (EstadoConductor.OCUPADO, ["30000004"]),
    ],
)
def test_listar_conductores_filtra_por_estado(uow, estado, dnis_esperados):
    uow.conductores.guardar(nuevo_conductor(dni="30000001", estado=EstadoConductor.DESCONECTADO))
    uow.conductores.guardar(nuevo_conductor(dni="30000002", estado=EstadoConductor.CONECTADO))
    uow.conductores.guardar(nuevo_conductor(dni="30000003", estado=EstadoConductor.DISPONIBLE))
    uow.conductores.guardar(nuevo_conductor(dni="30000004", estado=EstadoConductor.OCUPADO))

    assert dnis(uow.conductores.listar(estado=estado)) == dnis_esperados


def test_listar_conductores_filtra_por_tipo_de_vehiculo_con_al_menos_uno_de_ese_tipo(
    uow,
):
    con_auto = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    con_moto = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    con_ambos = uow.conductores.guardar(nuevo_conductor(dni="30000003"))
    uow.conductores.guardar(nuevo_conductor(dni="30000004"))  # sin vehiculos
    uow.vehiculos.guardar(nuevo_vehiculo(con_auto.id, "AAA111", TipoVehiculo.AUTO))
    uow.vehiculos.guardar(nuevo_vehiculo(con_moto.id, "BBB222", TipoVehiculo.MOTO))
    uow.vehiculos.guardar(nuevo_vehiculo(con_ambos.id, "CCC333", TipoVehiculo.AUTO))
    uow.vehiculos.guardar(nuevo_vehiculo(con_ambos.id, "DDD444", TipoVehiculo.MOTO))

    assert dnis(uow.conductores.listar(tipo_vehiculo=TipoVehiculo.AUTO)) == [
        "30000001",
        "30000003",
    ]
    assert dnis(uow.conductores.listar(tipo_vehiculo=TipoVehiculo.MOTO)) == [
        "30000002",
        "30000003",
    ]


def test_listar_conductores_filtra_por_tipo_de_servicio_habilitado_en_al_menos_un_vehiculo(uow):
    con_habilitado = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    con_sin_habilitar = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    uow.conductores.guardar(nuevo_conductor(dni="30000003"))  # sin vehiculos
    vehiculo_habilitado = nuevo_vehiculo(con_habilitado.id, "AAA111")
    vehiculo_habilitado.tipos_servicio[0].habilitado = True
    uow.vehiculos.guardar(vehiculo_habilitado)
    uow.vehiculos.guardar(nuevo_vehiculo(con_sin_habilitar.id, "BBB222"))

    assert dnis(uow.conductores.listar(tipo_servicio=TipoServicio.PASAJEROS)) == ["30000001"]
    assert uow.conductores.listar(tipo_servicio=TipoServicio.ENVIOS) == []


def test_listar_conductores_combina_los_filtros(uow):
    aprobado_disponible = uow.conductores.guardar(
        nuevo_conductor(
            dni="30000001",
            habilitacion=EstadoHabilitacion.APROBADA,
            estado=EstadoConductor.DISPONIBLE,
        )
    )
    aprobado_no_disponible = uow.conductores.guardar(
        nuevo_conductor(
            dni="30000002",
            habilitacion=EstadoHabilitacion.APROBADA,
            estado=EstadoConductor.CONECTADO,
        )
    )
    pendiente_disponible = uow.conductores.guardar(
        nuevo_conductor(dni="30000003", estado=EstadoConductor.DISPONIBLE)
    )
    for conductor, patente in [
        (aprobado_disponible, "AAA111"),
        (aprobado_no_disponible, "BBB222"),
        (pendiente_disponible, "CCC333"),
    ]:
        uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, patente))

    resultado = uow.conductores.listar(
        habilitado=True, estado=EstadoConductor.DISPONIBLE, tipo_vehiculo=TipoVehiculo.AUTO
    )

    assert dnis(resultado) == ["30000001"]


# --- Vehiculos ---


def test_guardar_vehiculo_asigna_un_uuid(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    primero = uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, "AAA111"))
    segundo = uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, "BBB222"))

    assert primero.id is not None
    assert isinstance(segundo.id, UUID) and segundo.id != primero.id


def test_obtener_vehiculo_devuelve_el_guardado_del_conductor(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    guardado = uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, "AAA111"))

    assert uow.vehiculos.obtener(conductor.id, guardado.id).patente == "AAA111"


def test_obtener_vehiculo_inexistente_devuelve_none(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    assert uow.vehiculos.obtener(conductor.id, ID_AUSENTE) is None


def test_obtener_vehiculo_de_otro_conductor_devuelve_none(uow):
    duenio = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    vehiculo = uow.vehiculos.guardar(nuevo_vehiculo(duenio.id, "AAA111"))

    assert uow.vehiculos.obtener(otro.id, vehiculo.id) is None


def test_guardar_vehiculo_con_patente_existente_lanza_patente_duplicada(uow):
    uno = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    uow.vehiculos.guardar(nuevo_vehiculo(uno.id, "AAA111"))

    with pytest.raises(PatenteDuplicada):
        uow.vehiculos.guardar(nuevo_vehiculo(otro.id, "AAA111"))


def test_guardar_de_nuevo_un_vehiculo_existente_lo_actualiza_sin_duplicar(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    vehiculo = uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, "AAA111"))
    vehiculo.habilitacion = EstadoHabilitacion.APROBADA

    actualizado = uow.vehiculos.guardar(vehiculo)

    assert actualizado.id == vehiculo.id
    assert uow.vehiculos.obtener(conductor.id, vehiculo.id).habilitacion is (
        EstadoHabilitacion.APROBADA
    )
    assert len(uow.vehiculos.listar_por_conductor(conductor.id)) == 1


def test_listar_vehiculos_devuelve_solo_los_del_conductor_en_orden_de_alta(uow):
    uno = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    uow.vehiculos.guardar(nuevo_vehiculo(uno.id, "AAA111"))
    uow.vehiculos.guardar(nuevo_vehiculo(otro.id, "BBB222"))
    uow.vehiculos.guardar(nuevo_vehiculo(uno.id, "CCC333"))

    assert patentes(uow.vehiculos.listar_por_conductor(uno.id)) == ["AAA111", "CCC333"]


def test_listar_vehiculos_de_un_conductor_sin_vehiculos_devuelve_lista_vacia(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    assert uow.vehiculos.listar_por_conductor(conductor.id) == []


def test_listar_vehiculos_filtra_por_tipo_y_por_habilitacion(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    uow.vehiculos.guardar(nuevo_vehiculo(conductor.id, "AAA111", TipoVehiculo.AUTO))
    uow.vehiculos.guardar(
        nuevo_vehiculo(
            conductor.id,
            "BBB222",
            TipoVehiculo.AUTO,
            habilitacion=EstadoHabilitacion.APROBADA,
        )
    )
    uow.vehiculos.guardar(
        nuevo_vehiculo(
            conductor.id,
            "CCC333",
            TipoVehiculo.MOTO,
            habilitacion=EstadoHabilitacion.APROBADA,
        )
    )

    por_tipo = uow.vehiculos.listar_por_conductor(conductor.id, tipo=TipoVehiculo.MOTO)
    por_habilitacion = uow.vehiculos.listar_por_conductor(
        conductor.id, habilitacion=EstadoHabilitacion.APROBADA
    )
    por_ambos = uow.vehiculos.listar_por_conductor(
        conductor.id, tipo=TipoVehiculo.AUTO, habilitacion=EstadoHabilitacion.APROBADA
    )

    assert patentes(por_tipo) == ["CCC333"]
    assert patentes(por_habilitacion) == ["BBB222", "CCC333"]
    assert patentes(por_ambos) == ["BBB222"]


# --- Documentos ---


def test_guardar_documento_asigna_un_uuid(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    primero = uow.documentos.guardar(conductor.id, nueva_licencia("LIC-1"))
    segundo = uow.documentos.guardar(conductor.id, nueva_licencia("LIC-2"))

    assert primero.id is not None
    assert isinstance(segundo.id, UUID) and segundo.id != primero.id


def test_listar_documentos_devuelve_solo_los_del_conductor_en_orden_de_alta(uow):
    uno = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    uow.documentos.guardar(uno.id, nueva_licencia("LIC-1"))
    uow.documentos.guardar(otro.id, nueva_licencia("LIC-2"))
    uow.documentos.guardar(uno.id, nueva_licencia("LIC-3"))

    numeros = [d.numero for d in uow.documentos.listar_por_conductor(uno.id)]

    assert numeros == ["LIC-1", "LIC-3"]


def test_listar_documentos_de_un_conductor_sin_documentos_devuelve_lista_vacia(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    assert uow.documentos.listar_por_conductor(conductor.id) == []


# --- Historial de habilitacion ---


def test_historial_del_conductor_devuelve_sus_eventos_en_orden_de_registro(uow):
    primero = nuevo_evento("Primero")
    segundo = nuevo_evento("Segundo")
    uow.habilitaciones.registrar_evento_conductor(C1, primero)
    uow.habilitaciones.registrar_evento_conductor(C2, nuevo_evento("De otro conductor"))
    uow.habilitaciones.registrar_evento_conductor(C1, segundo)

    assert uow.habilitaciones.historial_conductor(C1) == [primero, segundo]


def test_historial_del_vehiculo_devuelve_sus_eventos_en_orden_de_registro(uow):
    primero = nuevo_evento("Primero")
    segundo = nuevo_evento("Segundo")
    uow.habilitaciones.registrar_evento_vehiculo(V1, primero)
    uow.habilitaciones.registrar_evento_vehiculo(V2, nuevo_evento("De otro vehiculo"))
    uow.habilitaciones.registrar_evento_vehiculo(V1, segundo)

    assert uow.habilitaciones.historial_vehiculo(V1) == [primero, segundo]


def test_el_historial_del_conductor_y_el_del_vehiculo_son_independientes(uow):
    uow.habilitaciones.registrar_evento_conductor(C1, nuevo_evento("Del conductor"))

    assert uow.habilitaciones.historial_vehiculo(C1) == []


def test_historial_sin_eventos_devuelve_lista_vacia(uow):
    assert uow.habilitaciones.historial_conductor(C1) == []
    assert uow.habilitaciones.historial_vehiculo(C1) == []


def test_los_eventos_del_historial_traen_uuid_por_tipo_de_entidad(uow):
    uow.habilitaciones.registrar_evento_conductor(C1, nuevo_evento("c1-primero"))
    uow.habilitaciones.registrar_evento_vehiculo(V1, nuevo_evento("v1-primero"))
    uow.habilitaciones.registrar_evento_conductor(C2, nuevo_evento("c2-primero"))
    uow.habilitaciones.registrar_evento_conductor(C1, nuevo_evento("c1-segundo"))
    uow.habilitaciones.registrar_evento_vehiculo(V1, nuevo_evento("v1-segundo"))

    ids_conductor_1 = [e.id for e in uow.habilitaciones.historial_conductor(C1)]
    ids_conductor_2 = [e.id for e in uow.habilitaciones.historial_conductor(C2)]
    ids_vehiculo_1 = [e.id for e in uow.habilitaciones.historial_vehiculo(V1)]

    # la numeracion de la migracion es por tipo de entidad (como dos tablas)
    assert ids_conductor_1 == [
        id_uuid_legacy("evento_conductor", 1),
        id_uuid_legacy("evento_conductor", 3),
    ]
    assert ids_conductor_2 == [id_uuid_legacy("evento_conductor", 2)]
    assert ids_vehiculo_1 == [
        id_uuid_legacy("evento_vehiculo", 1),
        id_uuid_legacy("evento_vehiculo", 2),
    ]
    assert all(isinstance(i, UUID) for i in ids_conductor_1 + ids_conductor_2 + ids_vehiculo_1)


# --- Unidad de trabajo: bloqueo y transaccion ---


def test_bloquear_conductor_devuelve_el_conductor_o_none(uow):
    guardado = uow.conductores.guardar(nuevo_conductor(dni="30000001"))

    assert uow.bloquear_conductor(guardado.id).dni == "30000001"
    assert uow.bloquear_conductor(ID_AUSENTE) is None


def test_bloquear_vehiculo_devuelve_el_vehiculo_solo_si_es_del_conductor(uow):
    duenio = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    vehiculo = uow.vehiculos.guardar(nuevo_vehiculo(duenio.id, "AAA111"))

    assert uow.bloquear_vehiculo(duenio.id, vehiculo.id).patente == "AAA111"
    assert uow.bloquear_vehiculo(otro.id, vehiculo.id) is None
    assert uow.bloquear_vehiculo(duenio.id, ID_AUSENTE) is None


def test_commit_confirma_los_cambios_y_un_rollback_posterior_no_los_deshace(uow):
    with uow:
        conductor = uow.conductores.guardar(nuevo_conductor())
        uow.commit()
        uow.rollback()

    assert uow.conductores.obtener(conductor.id) is not None


def test_rollback_descarta_los_altas_no_confirmadas(uow):
    confirmado = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    uow.commit()
    sin_confirmar = uow.conductores.guardar(nuevo_conductor(dni="30000002"))

    uow.rollback()

    assert uow.conductores.obtener(confirmado.id) is not None
    assert uow.conductores.obtener(sin_confirmar.id) is None


def test_rollback_deshace_las_modificaciones_no_confirmadas(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    uow.commit()
    conductor.habilitacion = EstadoHabilitacion.APROBADA
    uow.conductores.guardar(conductor)
    uow.habilitaciones.registrar_evento_conductor(conductor.id, nuevo_evento())

    uow.rollback()

    assert uow.conductores.obtener(conductor.id).habilitacion is (EstadoHabilitacion.PENDIENTE)
    assert uow.habilitaciones.historial_conductor(conductor.id) == []


def test_salir_del_with_con_una_excepcion_descarta_lo_no_confirmado(uow):
    with pytest.raises(RuntimeError), uow:
        uow.conductores.guardar(nuevo_conductor())
        raise RuntimeError("falla a mitad de la transaccion")

    assert uow.conductores.listar() == []


def test_salir_del_with_sin_commit_descarta_lo_no_confirmado(uow):
    with uow:
        uow.conductores.guardar(nuevo_conductor())

    assert uow.conductores.listar() == []


def test_salir_del_with_despues_de_commit_conserva_los_cambios(uow):
    with uow:
        uow.conductores.guardar(nuevo_conductor())
        uow.commit()

    assert len(uow.conductores.listar()) == 1


# --- Reloj fijo ---


def test_el_reloj_fijo_implementa_el_puerto_y_devuelve_siempre_el_mismo_instante():
    reloj = RelojFijo(AHORA)

    assert isinstance(reloj, Reloj)
    assert reloj.ahora() == AHORA
    assert reloj.ahora() == AHORA


def test_el_reloj_fijo_devuelve_la_fecha_de_hoy():
    assert RelojFijo(AHORA).hoy() == date(2026, 6, 15)


def test_avanzar_dias_mueve_ahora_y_hoy():
    reloj = RelojFijo(AHORA)

    reloj.avanzar(dias=3)

    assert reloj.ahora() == datetime(2026, 6, 18, 23, 30, tzinfo=UTC)
    assert reloj.hoy() == date(2026, 6, 18)


def test_avanzar_un_dia_cruza_el_cambio_de_fecha():
    reloj = RelojFijo(datetime(2026, 6, 30, 23, 59, tzinfo=UTC))

    reloj.avanzar(dias=1)

    assert reloj.hoy() == date(2026, 7, 1)


# --- Listado por lote (vehiculos y documentos) ---


def sembrar_vehiculo_etiquetado(uow, id_conductor, etiqueta):
    uow.vehiculos.guardar(nuevo_vehiculo(id_conductor, patente=etiqueta))


def sembrar_documento_etiquetado(uow, id_conductor, etiqueta):
    uow.documentos.guardar(id_conductor, nueva_licencia(etiqueta))


POR_LOTE = pytest.mark.parametrize(
    ("repositorio", "sembrar", "etiqueta"),
    [
        pytest.param("vehiculos", sembrar_vehiculo_etiquetado, lambda v: v.patente, id="vehiculos"),
        pytest.param(
            "documentos", sembrar_documento_etiquetado, lambda d: d.numero, id="documentos"
        ),
    ],
)


@POR_LOTE
def test_listar_por_conductores_devuelve_una_clave_por_id_pedido_incluso_sin_datos(
    uow, repositorio, sembrar, etiqueta
):
    con_datos = uow.conductores.guardar(nuevo_conductor("30000001"))
    sin_datos = uow.conductores.guardar(nuevo_conductor("30000002"))
    sembrar(uow, con_datos.id, "A-1")

    resultado = getattr(uow, repositorio).listar_por_conductores([con_datos.id, sin_datos.id])

    assert set(resultado) == {con_datos.id, sin_datos.id}
    assert [etiqueta(x) for x in resultado[con_datos.id]] == ["A-1"]
    assert resultado[sin_datos.id] == []


@POR_LOTE
def test_listar_por_conductores_devuelve_cada_lista_en_orden_de_alta(
    uow, repositorio, sembrar, etiqueta
):
    uno = uow.conductores.guardar(nuevo_conductor("30000001"))
    otro = uow.conductores.guardar(nuevo_conductor("30000002"))
    for id_conductor, nombre in [(uno.id, "C"), (otro.id, "X"), (uno.id, "A"), (otro.id, "Y")]:
        sembrar(uow, id_conductor, nombre)

    resultado = getattr(uow, repositorio).listar_por_conductores([otro.id, uno.id])

    assert [etiqueta(x) for x in resultado[uno.id]] == ["C", "A"]
    assert [etiqueta(x) for x in resultado[otro.id]] == ["X", "Y"]


@POR_LOTE
def test_listar_por_conductores_no_mezcla_los_ids_no_pedidos(uow, repositorio, sembrar, etiqueta):
    pedido = uow.conductores.guardar(nuevo_conductor("30000001"))
    no_pedido = uow.conductores.guardar(nuevo_conductor("30000002"))
    sembrar(uow, pedido.id, "PEDIDO")
    sembrar(uow, no_pedido.id, "AJENO")

    resultado = getattr(uow, repositorio).listar_por_conductores([pedido.id])

    assert set(resultado) == {pedido.id}
    assert [etiqueta(x) for x in resultado[pedido.id]] == ["PEDIDO"]


@POR_LOTE
def test_listar_por_conductores_sin_ids_devuelve_un_diccionario_vacio(
    uow, repositorio, sembrar, etiqueta
):
    conductor = uow.conductores.guardar(nuevo_conductor())
    sembrar(uow, conductor.id, "A-1")

    assert getattr(uow, repositorio).listar_por_conductores([]) == {}


@POR_LOTE
def test_listar_por_conductores_con_ids_inexistentes_devuelve_listas_vacias(
    uow, repositorio, sembrar, etiqueta
):
    ausentes = [id_uuid_legacy("conductor", 998), ID_AUSENTE]
    assert getattr(uow, repositorio).listar_por_conductores(ausentes) == {
        ausentes[0]: [],
        ausentes[1]: [],
    }


# --- Solicitudes ---


def test_guardar_solicitud_conserva_la_oferta_id_entregada_por_m5(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    oferta_id = uuid4()

    guardada = uow.solicitudes.guardar(nueva_solicitud(conductor.id, oferta_id))

    assert guardada.id == oferta_id
    assert isinstance(guardada.id, UUID)


def test_obtener_solicitud_devuelve_la_guardada(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    guardada = uow.solicitudes.guardar(nueva_solicitud(conductor.id))

    assert uow.solicitudes.obtener(guardada.id).id_conductor == conductor.id


def test_obtener_solicitud_inexistente_devuelve_none(uow):
    assert uow.solicitudes.obtener(ID_AUSENTE) is None


def test_guardar_de_nuevo_una_oferta_existente_la_actualiza_sin_duplicar(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    solicitud = uow.solicitudes.guardar(nueva_solicitud(conductor.id))
    solicitud.estado = EstadoSolicitud.VENCIDA

    actualizada = uow.solicitudes.guardar(solicitud)

    assert actualizada.id == solicitud.id
    assert uow.solicitudes.obtener(solicitud.id).estado is EstadoSolicitud.VENCIDA
    assert len(uow.solicitudes.listar_por_conductor(conductor.id)) == 1


def test_listar_solicitudes_devuelve_solo_las_del_conductor_en_orden_de_alta(uow):
    uno = uow.conductores.guardar(nuevo_conductor(dni="30000001"))
    otro = uow.conductores.guardar(nuevo_conductor(dni="30000002"))
    primera = uow.solicitudes.guardar(nueva_solicitud(uno.id))
    uow.solicitudes.guardar(nueva_solicitud(otro.id))
    tercera = uow.solicitudes.guardar(nueva_solicitud(uno.id))

    ids = [solicitud.id for solicitud in uow.solicitudes.listar_por_conductor(uno.id)]

    assert ids == [primera.id, tercera.id]


def test_listar_solicitudes_de_un_conductor_sin_solicitudes_devuelve_lista_vacia(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())

    assert uow.solicitudes.listar_por_conductor(conductor.id) == []


# --- Calificaciones ---


def test_guardar_calificacion_devuelve_la_guardada_por_viaje(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    guardada = uow.calificaciones.guardar(nueva_calificacion(conductor.id))

    assert uow.calificaciones.obtener_por_viaje(guardada.id_viaje) == guardada


def test_guardar_calificacion_para_un_viaje_ya_calificado_lanza_duplicada(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    id_viaje = uuid4()
    uow.calificaciones.guardar(nueva_calificacion(conductor.id, id_viaje))

    with pytest.raises(CalificacionDuplicada):
        uow.calificaciones.guardar(nueva_calificacion(conductor.id, id_viaje, puntaje=2))


def test_guardar_calificacion_cliente_devuelve_la_guardada_por_conductor_y_viaje(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    guardada = uow.calificaciones.guardar_cliente(nueva_calificacion_cliente(conductor.id))

    assert uow.calificaciones.obtener_cliente(conductor.id, guardada.id_viaje) == guardada


def test_obtener_calificaciones_inexistentes_devuelve_none(uow):
    assert uow.calificaciones.obtener_por_viaje(ID_AUSENTE) is None
    assert uow.calificaciones.obtener_cliente(C1, ID_AUSENTE) is None


# --- Documentos del vehiculo ---


def test_guardar_documento_de_vehiculo_asigna_un_uuid(uow):
    primero = uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))
    segundo = uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-2"))

    assert primero.id is not None
    assert isinstance(segundo.id, UUID) and segundo.id != primero.id


def test_guardar_de_nuevo_un_documento_de_vehiculo_existente_lo_actualiza_sin_duplicar(uow):
    documento = uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))
    documento.numero = "SEG-1-RENOVADO"

    actualizado = uow.documentos_vehiculo.guardar(V1, documento)

    assert actualizado.id == documento.id
    numeros = [d.numero for d in uow.documentos_vehiculo.listar_por_vehiculo(V1)]
    assert numeros == ["SEG-1-RENOVADO"]


def test_listar_documentos_de_vehiculo_devuelve_solo_los_del_vehiculo_en_orden_de_alta(uow):
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))
    uow.documentos_vehiculo.guardar(V2, nuevo_documento_vehiculo("SEG-2"))
    uow.documentos_vehiculo.guardar(
        V1, nuevo_documento_vehiculo("VTV-1", TipoDocumentoVehiculo.VTV)
    )

    numeros = [d.numero for d in uow.documentos_vehiculo.listar_por_vehiculo(V1)]

    assert numeros == ["SEG-1", "VTV-1"]


def test_listar_documentos_de_un_vehiculo_sin_documentos_devuelve_lista_vacia(uow):
    assert uow.documentos_vehiculo.listar_por_vehiculo(V1) == []


def test_listar_documentos_por_vehiculos_devuelve_una_clave_por_id_pedido_incluso_sin_datos(uow):
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))

    resultado = uow.documentos_vehiculo.listar_por_vehiculos([V1, V2])

    assert set(resultado) == {V1, V2}
    assert [d.numero for d in resultado[V1]] == ["SEG-1"]
    assert resultado[V2] == []


def test_listar_documentos_por_vehiculos_devuelve_cada_lista_en_orden_de_alta(uow):
    for id_vehiculo, numero in [(V1, "C"), (V2, "X"), (V1, "A"), (V2, "Y")]:
        uow.documentos_vehiculo.guardar(id_vehiculo, nuevo_documento_vehiculo(numero))

    resultado = uow.documentos_vehiculo.listar_por_vehiculos([V2, V1])

    assert [d.numero for d in resultado[V1]] == ["C", "A"]
    assert [d.numero for d in resultado[V2]] == ["X", "Y"]


def test_listar_documentos_por_vehiculos_no_mezcla_los_ids_no_pedidos(uow):
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("PEDIDO"))
    uow.documentos_vehiculo.guardar(V2, nuevo_documento_vehiculo("AJENO"))

    resultado = uow.documentos_vehiculo.listar_por_vehiculos([V1])

    assert set(resultado) == {V1}
    assert [d.numero for d in resultado[V1]] == ["PEDIDO"]


def test_listar_documentos_por_vehiculos_sin_ids_devuelve_un_diccionario_vacio(uow):
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))

    assert uow.documentos_vehiculo.listar_por_vehiculos([]) == {}


# --- Unidad de trabajo: solicitudes y documentos del vehiculo ---


def test_bloquear_solicitud_devuelve_la_solicitud_o_none(uow):
    conductor = uow.conductores.guardar(nuevo_conductor())
    guardada = uow.solicitudes.guardar(nueva_solicitud(conductor.id))

    assert uow.bloquear_solicitud(guardada.id).id_conductor == conductor.id
    assert uow.bloquear_solicitud(ID_AUSENTE) is None


def test_rollback_descarta_las_solicitudes_calificaciones_y_documentos_de_vehiculo_no_confirmados(
    uow,
):
    conductor = uow.conductores.guardar(nuevo_conductor())
    confirmada = uow.solicitudes.guardar(nueva_solicitud(conductor.id))
    calificacion_confirmada = uow.calificaciones.guardar(nueva_calificacion(conductor.id))
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-1"))
    uow.commit()
    sin_confirmar = uow.solicitudes.guardar(nueva_solicitud(conductor.id))
    calificacion_sin_confirmar = uow.calificaciones.guardar(nueva_calificacion(conductor.id))
    uow.documentos_vehiculo.guardar(V1, nuevo_documento_vehiculo("SEG-2"))

    uow.rollback()

    assert uow.solicitudes.obtener(confirmada.id) is not None
    assert uow.solicitudes.obtener(sin_confirmar.id) is None
    assert uow.calificaciones.obtener_por_viaje(calificacion_confirmada.id_viaje) is not None
    assert uow.calificaciones.obtener_por_viaje(calificacion_sin_confirmar.id_viaje) is None
    numeros = [d.numero for d in uow.documentos_vehiculo.listar_por_vehiculo(V1)]
    assert numeros == ["SEG-1"]
