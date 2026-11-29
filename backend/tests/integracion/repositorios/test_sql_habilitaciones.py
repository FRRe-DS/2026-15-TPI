"""El repositorio SQL de habilitaciones trabaja con IDs UUID del contrato 3.0.0.

El historial devuelve eventos completos, con fecha aware en UTC y el `id_operador`
como UUID. Las pruebas siguen exigiendo el orden de registro y la independencia entre
historiales de conductores y vehiculos; los IDs de entidad ya no son secuenciales.
"""

from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID, uuid4

import pytest
from app.dominio.habilitacion import AccionHabilitacion, EstadoHabilitacion, EventoHabilitacion
from app.infraestructura.db.ids import id_uuid_legacy
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.db.modelos import Vehiculo as VehiculoOrm
from app.infraestructura.repositorios.sql_habilitaciones import SqlRepositorioHabilitaciones
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

PENDIENTE = EstadoHabilitacion.PENDIENTE
APROBADA = EstadoHabilitacion.APROBADA
FECHA = datetime(2026, 6, 15, 12, 30, 45, 123456, tzinfo=UTC)
ID_OPERADOR = id_uuid_legacy("operador", 101)

CONDUCTOR = ("registrar_evento_conductor", "historial_conductor")
VEHICULO = ("registrar_evento_vehiculo", "historial_vehiculo")
POR_ENTIDAD = pytest.mark.parametrize(
    ("registrar", "historial"),
    [pytest.param(*CONDUCTOR, id="conductor"), pytest.param(*VEHICULO, id="vehiculo")],
)

METODOS_PUBLICOS_DEL_PUERTO = {
    "registrar_evento_conductor",
    "registrar_evento_vehiculo",
    "historial_conductor",
    "historial_vehiculo",
}


@pytest.fixture
def repositorio(sesion_bd):
    return SqlRepositorioHabilitaciones(sesion_bd)


@pytest.fixture
def entidades(sesion_bd):
    conductores = []
    for dni in ("30000001", "30000002"):
        fila = ConductorOrm(
            dni=dni,
            nombre="Ana",
            apellido="Perez",
            telefono="+54 379 4000000",
            email="ana@example.com",
        )
        sesion_bd.add(fila)
        conductores.append(fila)
    sesion_bd.flush()

    vehiculos = []
    for patente in ("AAA111", "BBB222"):
        fila = VehiculoOrm(
            id_conductor=conductores[0].id_conductor,
            patente=patente,
            marca="Toyota",
            modelo="Etios",
            anio=2019,
            tipo="AUTO",
        )
        sesion_bd.add(fila)
        vehiculos.append(fila)
    sesion_bd.flush()

    return {
        "registrar_evento_conductor": {
            "primero": conductores[0].id_conductor,
            "segundo": conductores[1].id_conductor,
            "inexistente": uuid4(),
        },
        "registrar_evento_vehiculo": {
            "primero": vehiculos[0].id_vehiculo,
            "segundo": vehiculos[1].id_vehiculo,
            "inexistente": uuid4(),
        },
    }


def ids_de(entidades, registrar):
    return entidades[registrar]


def evento(motivo="Documentacion revisada", fecha=FECHA, **cambios):
    datos = {
        "accion": AccionHabilitacion.APROBAR,
        "estado_anterior": PENDIENTE,
        "estado_nuevo": APROBADA,
        "motivo": motivo,
        "id_operador": ID_OPERADOR,
        "fecha": fecha,
    }
    datos.update(cambios)
    return EventoHabilitacion(**datos)


def alta():
    return evento(
        "Alta",
        accion=AccionHabilitacion.ALTA,
        estado_anterior=None,
        estado_nuevo=PENDIENTE,
        id_operador=None,
    )


@POR_ENTIDAD
def test_el_historial_confirmado_devuelve_el_evento_con_todos_sus_campos(
    repositorio, entidades, sesion_bd, fabrica_sesiones, registrar, historial
):
    ids = ids_de(entidades, registrar)
    en_otra_zona = datetime(2026, 6, 15, 9, 30, 45, 123456, tzinfo=timezone(timedelta(hours=-3)))
    original = evento(fecha=en_otra_zona)
    getattr(repositorio, registrar)(ids["primero"], original)
    sesion_bd.commit()

    with fabrica_sesiones() as otra_sesion:
        [leido] = getattr(SqlRepositorioHabilitaciones(otra_sesion), historial)(ids["primero"])

    assert isinstance(leido, EventoHabilitacion)
    assert isinstance(leido.id, UUID)
    assert leido.accion is AccionHabilitacion.APROBAR
    assert leido.estado_anterior is PENDIENTE
    assert leido.estado_nuevo is APROBADA
    assert leido.motivo == "Documentacion revisada"
    assert leido.id_operador == ID_OPERADOR
    assert leido.fecha == original.fecha
    assert leido.fecha.utcoffset() == timedelta(0)


@POR_ENTIDAD
def test_el_evento_de_alta_con_valores_nulos_hace_ida_y_vuelta(
    repositorio, entidades, sesion_bd, fabrica_sesiones, registrar, historial
):
    ids = ids_de(entidades, registrar)
    getattr(repositorio, registrar)(ids["primero"], alta())
    sesion_bd.commit()

    with fabrica_sesiones() as otra_sesion:
        [leido] = getattr(SqlRepositorioHabilitaciones(otra_sesion), historial)(ids["primero"])

    assert leido.accion is AccionHabilitacion.ALTA
    assert leido.estado_anterior is None
    assert leido.estado_nuevo is PENDIENTE
    assert leido.id_operador is None
    assert leido.fecha == FECHA


@POR_ENTIDAD
def test_el_historial_va_en_orden_de_registro_aunque_las_fechas_no_lo_esten(
    repositorio, entidades, registrar, historial
):
    ids = ids_de(entidades, registrar)
    tercero_en_fecha = evento("Primero registrado", fecha=FECHA + timedelta(days=2))
    primero_en_fecha = evento("Segundo registrado", fecha=FECHA)
    medio_en_fecha = evento("Tercero registrado", fecha=FECHA + timedelta(days=1))
    for e in (tercero_en_fecha, primero_en_fecha, medio_en_fecha):
        getattr(repositorio, registrar)(ids["primero"], e)

    motivos = [e.motivo for e in getattr(repositorio, historial)(ids["primero"])]

    assert motivos == ["Primero registrado", "Segundo registrado", "Tercero registrado"]


def test_los_historiales_de_conductor_y_de_vehiculo_son_independientes(repositorio, entidades):
    id_conductor = ids_de(entidades, "registrar_evento_conductor")["primero"]
    id_vehiculo = ids_de(entidades, "registrar_evento_vehiculo")["primero"]
    repositorio.registrar_evento_conductor(id_conductor, evento("Del conductor"))
    repositorio.registrar_evento_vehiculo(id_vehiculo, evento("Del vehiculo"))

    assert [e.motivo for e in repositorio.historial_conductor(id_conductor)] == ["Del conductor"]
    assert [e.motivo for e in repositorio.historial_vehiculo(id_vehiculo)] == ["Del vehiculo"]


@POR_ENTIDAD
def test_el_historial_de_una_entidad_no_se_mezcla_con_el_de_otra_del_mismo_tipo(
    repositorio, entidades, registrar, historial
):
    ids = ids_de(entidades, registrar)
    getattr(repositorio, registrar)(ids["primero"], evento("De la entidad 1"))
    getattr(repositorio, registrar)(ids["segundo"], evento("De la entidad 2"))

    assert [e.motivo for e in getattr(repositorio, historial)(ids["primero"])] == [
        "De la entidad 1"
    ]
    assert [e.motivo for e in getattr(repositorio, historial)(ids["segundo"])] == [
        "De la entidad 2"
    ]


@POR_ENTIDAD
def test_historial_sin_eventos_o_de_una_entidad_inexistente_es_una_lista_vacia(
    repositorio, entidades, registrar, historial
):
    ids = ids_de(entidades, registrar)
    getattr(repositorio, registrar)(ids["primero"], evento())

    assert getattr(repositorio, historial)(ids["segundo"]) == []
    assert getattr(repositorio, historial)(ids["inexistente"]) == []


def test_el_repositorio_no_ofrece_operaciones_de_actualizar_ni_borrar(repositorio):
    publicos = {
        nombre
        for nombre in dir(repositorio)
        if not nombre.startswith("_") and callable(getattr(repositorio, nombre))
    }

    assert publicos == METODOS_PUBLICOS_DEL_PUERTO


def test_registrar_un_evento_no_modifica_el_estado_de_la_entidad(repositorio, entidades, sesion_bd):
    id_conductor = ids_de(entidades, "registrar_evento_conductor")["primero"]
    id_vehiculo = ids_de(entidades, "registrar_evento_vehiculo")["primero"]
    repositorio.registrar_evento_conductor(id_conductor, evento())
    repositorio.registrar_evento_vehiculo(id_vehiculo, evento())

    estado_conductor = sesion_bd.execute(
        text("SELECT estado_habilitacion FROM conductor WHERE id_conductor = :id_conductor"),
        {"id_conductor": id_conductor},
    ).scalar_one()
    estado_vehiculo = sesion_bd.execute(
        text("SELECT estado_habilitacion FROM vehiculo WHERE id_vehiculo = :id_vehiculo"),
        {"id_vehiculo": id_vehiculo},
    ).scalar_one()

    assert estado_conductor == "PENDIENTE"
    assert estado_vehiculo == "PENDIENTE"


@POR_ENTIDAD
@pytest.mark.parametrize("motivo", ["", "   "], ids=["vacio", "solo_espacios"])
def test_un_motivo_vacio_viola_el_check_y_la_sesion_sigue_usable(
    repositorio, entidades, registrar, historial, motivo
):
    ids = ids_de(entidades, registrar)
    with pytest.raises(IntegrityError):
        getattr(repositorio, registrar)(ids["primero"], evento(motivo))

    getattr(repositorio, registrar)(ids["primero"], evento("Motivo valido"))
    assert [e.motivo for e in getattr(repositorio, historial)(ids["primero"])] == ["Motivo valido"]


@POR_ENTIDAD
def test_registrar_para_una_entidad_inexistente_propaga_el_integrity_error_de_la_fk(
    repositorio, entidades, registrar, historial
):
    ids = ids_de(entidades, registrar)
    with pytest.raises(IntegrityError):
        getattr(repositorio, registrar)(ids["inexistente"], evento())

    assert getattr(repositorio, historial)(ids["inexistente"]) == []
    getattr(repositorio, registrar)(ids["primero"], evento())
    assert len(getattr(repositorio, historial)(ids["primero"])) == 1


POR_ENTIDAD_Y_TABLA = pytest.mark.parametrize(
    ("registrar", "historial", "tabla", "columna_de_la_entidad"),
    [
        pytest.param(*CONDUCTOR, "habilitacion_evento_conductor", "id_conductor", id="conductor"),
        pytest.param(*VEHICULO, "habilitacion_evento_vehiculo", "id_vehiculo", id="vehiculo"),
    ],
)


@POR_ENTIDAD_Y_TABLA
def test_el_historial_trae_el_id_de_la_fila_de_cada_evento(
    repositorio,
    entidades,
    sesion_bd,
    fabrica_sesiones,
    registrar,
    historial,
    tabla,
    columna_de_la_entidad,
):
    ids = ids_de(entidades, registrar)
    getattr(repositorio, registrar)(ids["primero"], evento("primero"))
    getattr(repositorio, registrar)(ids["segundo"], evento("de otra entidad"))
    getattr(repositorio, registrar)(ids["primero"], evento("segundo"))
    getattr(repositorio, registrar)(ids["primero"], evento("tercero"))
    sesion_bd.commit()

    with fabrica_sesiones() as otra_sesion:
        ids_en_la_base = (
            otra_sesion.execute(
                text(f"SELECT id_evento FROM {tabla} WHERE {columna_de_la_entidad} = :id"),
                {"id": ids["primero"]},
            )
            .scalars()
            .all()
        )
        ids_del_historial = [
            e.id
            for e in getattr(SqlRepositorioHabilitaciones(otra_sesion), historial)(ids["primero"])
        ]

    assert len(ids_en_la_base) == 3
    assert set(ids_del_historial) == set(ids_en_la_base)
    assert len(ids_del_historial) == len(ids_en_la_base)


def test_los_ids_de_los_eventos_de_conductor_y_de_vehiculo_se_cuentan_por_separado(
    repositorio, entidades
):
    id_conductor = ids_de(entidades, "registrar_evento_conductor")["primero"]
    id_vehiculo = ids_de(entidades, "registrar_evento_vehiculo")["primero"]
    repositorio.registrar_evento_conductor(id_conductor, evento("c1"))
    repositorio.registrar_evento_vehiculo(id_vehiculo, evento("v1"))
    repositorio.registrar_evento_conductor(id_conductor, evento("c2"))

    conductores = [e.id for e in repositorio.historial_conductor(id_conductor)]
    vehiculos = [e.id for e in repositorio.historial_vehiculo(id_vehiculo)]

    assert all(isinstance(id_evento, UUID) for id_evento in conductores + vehiculos)
    assert len(conductores) == 2
    assert len(vehiculos) == 1
    assert set(conductores).isdisjoint(vehiculos)
