"""El outbox SQL de avisos a M4 reemplaza al pendiente, reserva y no pisa resultados viejos.

`encolar`, `reclamar` y `registrar_resultado` hacen flush (no commit). La base defiende que
haya un solo aviso pendiente por conductor y tipo.
"""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from app.dominio.aviso_m4 import AvisoM4, EstadoAviso, TipoAviso
from app.infraestructura.db.modelos import Conductor as ConductorOrm
from app.infraestructura.repositorios.sql_avisos_m4 import SqlRepositorioAvisosM4
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

AHORA = datetime(2026, 12, 1, 15, 4, 5, 123456, tzinfo=UTC)
RESERVA = AHORA + timedelta(seconds=60)
ESTADO = TipoAviso.ESTADO_OPERATIVO
UBICACION = TipoAviso.UBICACION


@pytest.fixture
def repositorio(sesion_bd):
    return SqlRepositorioAvisosM4(sesion_bd)


def sembrar_conductor(sesion, dni="30123456"):
    fila = ConductorOrm(
        dni=dni, nombre="Ana", apellido="Perez", telefono="+54 379 4000000", email="ana@example.com"
    )
    sesion.add(fila)
    sesion.flush()
    return fila.id_conductor


def nuevo_aviso(id_conductor, *, tipo=ESTADO, contenido=None, ocurrido_en=AHORA, **cambios):
    return AvisoM4(
        id_conductor=id_conductor,
        tipo=tipo,
        contenido=contenido or {"connected": True, "available": False},
        ocurrido_en=ocurrido_en,
        proximo_intento=cambios.pop("proximo_intento", ocurrido_en),
        **cambios,
    )


def test_encolar_guarda_el_aviso_pendiente_con_todos_sus_datos(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    aviso = nuevo_aviso(conductor, contenido={"connected": True, "available": True})

    guardado = repositorio.encolar(aviso)

    assert guardado.id is not None
    [leido] = repositorio.listar_por_conductor(conductor)
    assert leido == guardado
    assert leido.id_evento == aviso.id_evento
    assert leido.tipo is ESTADO
    assert leido.contenido == {"connected": True, "available": True}
    assert leido.ocurrido_en == AHORA
    assert leido.estado is EstadoAviso.PENDIENTE
    assert leido.intentos == 0
    assert leido.ultimo_error is None


def test_encolar_otro_del_mismo_tipo_reemplaza_al_pendiente(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    primero = repositorio.encolar(nuevo_aviso(conductor))
    primero_con_fallos = repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)[0]
    primero_con_fallos.registrar_fallo("503", AHORA)
    repositorio.registrar_resultado(primero_con_fallos)
    nuevo = nuevo_aviso(
        conductor,
        contenido={"connected": False, "available": False},
        ocurrido_en=AHORA + timedelta(seconds=5),
    )

    repositorio.encolar(nuevo)

    [unico] = repositorio.listar_por_conductor(conductor)
    assert unico.id == primero.id
    assert unico.id_evento == nuevo.id_evento
    assert unico.id_evento != primero.id_evento
    assert unico.contenido == {"connected": False, "available": False}
    assert unico.ocurrido_en == AHORA + timedelta(seconds=5)
    assert unico.intentos == 0
    assert unico.ultimo_error is None
    assert unico.proximo_intento == AHORA + timedelta(seconds=5)


def test_el_estado_operativo_y_la_ubicacion_conviven(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)

    repositorio.encolar(nuevo_aviso(conductor))
    repositorio.encolar(
        nuevo_aviso(
            conductor,
            tipo=UBICACION,
            contenido={"latitud": -27.45, "longitud": -58.98, "timestamp_ubicacion": "x"},
        )
    )

    assert [a.tipo for a in repositorio.listar_por_conductor(conductor)] == [ESTADO, UBICACION]


def test_un_aviso_nuevo_no_reemplaza_a_uno_ya_cerrado(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    repositorio.encolar(nuevo_aviso(conductor))
    [tomado] = repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)
    tomado.marcar_entregado()
    repositorio.registrar_resultado(tomado)

    repositorio.encolar(nuevo_aviso(conductor, ocurrido_en=AHORA + timedelta(seconds=9)))

    estados = [a.estado for a in repositorio.listar_por_conductor(conductor)]
    assert estados == [EstadoAviso.ENVIADO, EstadoAviso.PENDIENTE]


def test_reclamar_toma_solo_los_vencidos_en_orden_y_los_reserva(repositorio, sesion_bd) -> None:
    ana = sembrar_conductor(sesion_bd, "30123456")
    bruno = sembrar_conductor(sesion_bd, "30123457")
    repositorio.encolar(nuevo_aviso(bruno, ocurrido_en=AHORA - timedelta(seconds=10)))
    repositorio.encolar(nuevo_aviso(ana, tipo=UBICACION, contenido={"latitud": 1}))
    repositorio.encolar(nuevo_aviso(ana))
    repositorio.encolar(
        nuevo_aviso(
            sembrar_conductor(sesion_bd, "30123458"),
            proximo_intento=AHORA + timedelta(seconds=2),
        )
    )

    tomados = repositorio.reclamar(ahora=AHORA, limite=10, reservado_hasta=RESERVA)

    assert [(a.id_conductor, a.tipo) for a in tomados] == [
        (bruno, ESTADO),
        (ana, ESTADO),
        (ana, UBICACION),
    ]
    assert repositorio.reclamar(ahora=AHORA, limite=10, reservado_hasta=RESERVA) == []


def test_reclamar_respeta_el_limite(repositorio, sesion_bd) -> None:
    for dni in ("30123456", "30123457", "30123458"):
        repositorio.encolar(nuevo_aviso(sembrar_conductor(sesion_bd, dni)))

    assert len(repositorio.reclamar(ahora=AHORA, limite=2, reservado_hasta=RESERVA)) == 2
    assert len(repositorio.reclamar(ahora=AHORA, limite=2, reservado_hasta=RESERVA)) == 1


def test_una_reserva_vencida_vuelve_a_tomarse(repositorio, sesion_bd) -> None:
    repositorio.encolar(nuevo_aviso(sembrar_conductor(sesion_bd)))
    repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)

    despues = repositorio.reclamar(
        ahora=RESERVA, limite=5, reservado_hasta=RESERVA + timedelta(seconds=60)
    )

    assert len(despues) == 1


def test_registrar_resultado_guarda_el_estado_los_intentos_y_libera_la_reserva(
    repositorio, sesion_bd
) -> None:
    conductor = sembrar_conductor(sesion_bd)
    repositorio.encolar(nuevo_aviso(conductor))
    [aviso] = repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)
    aviso.registrar_fallo("503", AHORA)

    assert repositorio.registrar_resultado(aviso) is True

    [leido] = repositorio.listar_por_conductor(conductor)
    assert leido.intentos == 1
    assert leido.ultimo_error == "503"
    assert leido.proximo_intento == AHORA + timedelta(seconds=2)
    assert (
        len(
            repositorio.reclamar(
                ahora=AHORA + timedelta(seconds=2), limite=5, reservado_hasta=RESERVA
            )
        )
        == 1
    )


def test_el_resultado_de_un_aviso_reemplazado_se_ignora(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    repositorio.encolar(nuevo_aviso(conductor))
    [viejo] = repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)
    repositorio.encolar(nuevo_aviso(conductor, contenido={"connected": False, "available": False}))
    viejo.marcar_entregado()

    assert repositorio.registrar_resultado(viejo) is False

    [vigente] = repositorio.listar_por_conductor(conductor)
    assert vigente.estado is EstadoAviso.PENDIENTE
    assert vigente.contenido == {"connected": False, "available": False}


def test_el_resultado_de_un_aviso_ya_cerrado_se_ignora(repositorio, sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    repositorio.encolar(nuevo_aviso(conductor))
    [aviso] = repositorio.reclamar(ahora=AHORA, limite=5, reservado_hasta=RESERVA)
    aviso.marcar_entregado()
    repositorio.registrar_resultado(aviso)
    otra_vez = AvisoM4(**{**aviso.__dict__, "estado": EstadoAviso.FALLIDO})

    assert repositorio.registrar_resultado(otra_vez) is False
    assert repositorio.listar_por_conductor(conductor)[0].estado is EstadoAviso.ENVIADO


def test_la_base_impide_dos_pendientes_del_mismo_conductor_y_tipo(sesion_bd) -> None:
    conductor = sembrar_conductor(sesion_bd)
    insertar = text(
        "INSERT INTO aviso_m4 (id_evento, id_conductor, tipo, contenido, ocurrido_en, "
        "proximo_intento) VALUES (:e, :c, 'ESTADO_OPERATIVO', '{}', now(), now())"
    )
    sesion_bd.execute(insertar, {"e": uuid4(), "c": conductor})

    with pytest.raises(IntegrityError):
        sesion_bd.execute(insertar, {"e": uuid4(), "c": conductor})
    sesion_bd.rollback()


def test_dos_instancias_no_toman_el_mismo_aviso(fabrica_sesiones, sesion_bd) -> None:
    for dni in ("30123456", "30123457"):
        SqlRepositorioAvisosM4(sesion_bd).encolar(nuevo_aviso(sembrar_conductor(sesion_bd, dni)))
    sesion_bd.commit()

    with fabrica_sesiones() as primera, fabrica_sesiones() as segunda:
        del_primero = SqlRepositorioAvisosM4(primera).reclamar(
            ahora=AHORA, limite=1, reservado_hasta=RESERVA
        )
        # La primera instancia no confirmó: su fila sigue bloqueada para la segunda.
        del_segundo = SqlRepositorioAvisosM4(segunda).reclamar(
            ahora=AHORA, limite=5, reservado_hasta=RESERVA
        )
        primera.commit()
        segunda.commit()

    assert len(del_primero) == 1
    assert len(del_segundo) == 1
    assert del_primero[0].id != del_segundo[0].id


# Es la sentencia de docs/integraciones/m4-avisos.md: reencola el FALLIDO que es el último aviso
# de su conductor y tipo.
REENCOLAR_FALLIDOS = """
UPDATE aviso_m4
SET estado = 'PENDIENTE', intentos = 0, proximo_intento = now(), reservado_hasta = NULL,
    ultimo_error = NULL, id_evento = gen_random_uuid(), fecha_act = now()
WHERE id_aviso IN (
    SELECT id_aviso FROM (
        SELECT DISTINCT ON (id_conductor, tipo) id_aviso, estado
        FROM aviso_m4
        ORDER BY id_conductor, tipo, ocurrido_en DESC, fecha_alta DESC
    ) AS ultimo
    WHERE ultimo.estado = 'FALLIDO'
)
"""


def _fallar(repositorio, ocurrido_en):
    [aviso] = repositorio.reclamar(ahora=ocurrido_en, limite=1, reservado_hasta=ocurrido_en)
    aviso.rechazar("422 X")
    repositorio.registrar_resultado(aviso)


def test_el_sql_documentado_reencola_solo_el_ultimo_fallido_de_cada_conductor_y_tipo(
    repositorio, sesion_bd
) -> None:
    con_pendiente = sembrar_conductor(sesion_bd, "30123456")
    sin_pendiente = sembrar_conductor(sesion_bd, "30123457")
    for instante in (AHORA, AHORA + timedelta(seconds=10)):
        repositorio.encolar(nuevo_aviso(sin_pendiente, ocurrido_en=instante))
        _fallar(repositorio, instante)
    repositorio.encolar(nuevo_aviso(con_pendiente))
    _fallar(repositorio, AHORA)
    repositorio.encolar(nuevo_aviso(con_pendiente, ocurrido_en=AHORA + timedelta(seconds=30)))

    sesion_bd.execute(text(REENCOLAR_FALLIDOS))

    estados_sin_pendiente = [a.estado for a in repositorio.listar_por_conductor(sin_pendiente)]
    assert estados_sin_pendiente == [EstadoAviso.FALLIDO, EstadoAviso.PENDIENTE]
    estados_con_pendiente = [a.estado for a in repositorio.listar_por_conductor(con_pendiente)]
    assert estados_con_pendiente == [EstadoAviso.FALLIDO, EstadoAviso.PENDIENTE]
    [reencolado] = [
        a for a in repositorio.listar_por_conductor(sin_pendiente) if a.estado.name == "PENDIENTE"
    ]
    assert reencolado.ocurrido_en == AHORA + timedelta(seconds=10)
    assert reencolado.ultimo_error is None


def _entregar(repositorio, ocurrido_en):
    [aviso] = repositorio.reclamar(ahora=ocurrido_en, limite=1, reservado_hasta=ocurrido_en)
    aviso.marcar_entregado()
    repositorio.registrar_resultado(aviso)


def test_el_sql_documentado_no_reencola_un_fallido_si_despues_hubo_un_aviso_entregado(
    repositorio, sesion_bd
) -> None:
    conductor = sembrar_conductor(sesion_bd)
    repositorio.encolar(nuevo_aviso(conductor, contenido={"connected": True, "available": True}))
    _fallar(repositorio, AHORA)
    desconexion = AHORA + timedelta(minutes=5)
    repositorio.encolar(
        nuevo_aviso(
            conductor, contenido={"connected": False, "available": False}, ocurrido_en=desconexion
        )
    )
    _entregar(repositorio, desconexion)

    sesion_bd.execute(text(REENCOLAR_FALLIDOS))

    estados = [a.estado for a in repositorio.listar_por_conductor(conductor)]
    assert estados == [EstadoAviso.FALLIDO, EstadoAviso.ENVIADO]


def _cerrar(repositorio, ocurrido_en, estado):
    [aviso] = repositorio.reclamar(ahora=ocurrido_en, limite=1, reservado_hasta=ocurrido_en)
    aviso.estado = estado
    repositorio.registrar_resultado(aviso)


def test_purgar_cerrados_borra_por_tipo_y_antiguedad_y_deja_los_pendientes(
    repositorio, sesion_bd
) -> None:
    conductor = sembrar_conductor(sesion_bd)
    limite_estados = AHORA - timedelta(days=7)
    limite_ubicaciones = AHORA - timedelta(minutes=10)
    viejo_estado = limite_estados - timedelta(seconds=1)
    nuevo_estado = limite_estados + timedelta(seconds=1)
    viejo_ubicacion = limite_ubicaciones - timedelta(seconds=1)
    nuevo_ubicacion = limite_ubicaciones + timedelta(seconds=1)
    for tipo, instante, estado in (
        (ESTADO, viejo_estado, EstadoAviso.ENVIADO),
        (ESTADO, nuevo_estado, EstadoAviso.DESCARTADO),
        (UBICACION, viejo_ubicacion, EstadoAviso.FALLIDO),
        (UBICACION, nuevo_ubicacion, EstadoAviso.ENVIADO),
    ):
        repositorio.encolar(nuevo_aviso(conductor, tipo=tipo, ocurrido_en=instante))
        _cerrar(repositorio, instante, estado)
    repositorio.encolar(nuevo_aviso(conductor, ocurrido_en=AHORA - timedelta(days=30)))

    borrados = repositorio.purgar_cerrados(
        estados_antes_de=limite_estados, ubicaciones_antes_de=limite_ubicaciones
    )

    assert borrados == 2
    quedan = [
        (a.tipo, a.estado, a.ocurrido_en) for a in repositorio.listar_por_conductor(conductor)
    ]
    assert quedan == [
        (ESTADO, EstadoAviso.PENDIENTE, AHORA - timedelta(days=30)),
        (ESTADO, EstadoAviso.DESCARTADO, nuevo_estado),
        (UBICACION, EstadoAviso.ENVIADO, nuevo_ubicacion),
    ]
