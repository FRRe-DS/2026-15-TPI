"""Politica pura de acceso por rol y por conductor (US1 y US8).

Firmas bajo prueba:
    Identidad(roles, id_conductor=None, id_operador=None)
    verificar_acceso(identidad, id_conductor_recurso, admite) -> None
    verificar_rol(identidad, admite) -> None

`admite` es el conjunto de roles que la operacion permite. Con varios roles en el token
vale el que mas permite: un token de conductor y operador no queda limitado por el
`id_conductor` cuando la operacion admite al operador.
"""

import pytest
from app.aplicacion.politicas.acceso import (
    ROL_M1_CLIENTES,
    ROL_M1_SOLICITUD,
    ROL_M1_UBICACION,
    ROLES_ALTA_CONDUCTOR,
    ROLES_CALIFICAR_CONDUCTOR,
    ROLES_LISTAR_CONDUCTORES,
    ROLES_RECIBIR_OFERTAS,
    Identidad,
    verificar_acceso,
    verificar_rol,
)
from app.dominio.errores import AccesoProhibido, RolNoAutorizado

from tests.ids import uid

LECTURA_CONDUCTOR = frozenset({"operador", "conductor", "servicio"})
LECTURA_CONDUCTOR_M4 = LECTURA_CONDUCTOR | {"ubicacion-be"}
ESCRITURA_CONDUCTOR = frozenset({"operador", "conductor"})


def identidad(*roles, id_conductor=None, id_operador=None):
    return Identidad(
        roles=frozenset(roles),
        id_conductor=id_conductor,
        id_operador=id_operador,
    )


# --- verificar_acceso: operador, conductor y servicio sobre un conductor ---


def test_el_operador_pasa_sin_id_conductor():
    verificar_acceso(identidad("operador", id_operador=uid(3)), uid(5), LECTURA_CONDUCTOR)


def test_el_conductor_pasa_sobre_su_propio_id():
    verificar_acceso(identidad("conductor", id_conductor=uid(7)), uid(7), LECTURA_CONDUCTOR)


def test_el_conductor_sobre_otro_id_lanza_acceso_prohibido():
    with pytest.raises(AccesoProhibido):
        verificar_acceso(identidad("conductor", id_conductor=uid(7)), uid(8), LECTURA_CONDUCTOR)


@pytest.mark.parametrize(
    "id_conductor",
    [None, True, False, "7", 7.0, 7],
    ids=["nulo", "true", "false", "texto", "flotante", "entero"],
)
def test_el_conductor_sin_id_uuid_lanza_acceso_prohibido(id_conductor):
    with pytest.raises(AccesoProhibido):
        verificar_acceso(
            identidad("conductor", id_conductor=id_conductor),
            uid(7),
            LECTURA_CONDUCTOR,
        )


def test_el_servicio_pasa_solo_si_la_operacion_lo_admite():
    verificar_acceso(identidad("servicio"), uid(7), LECTURA_CONDUCTOR)

    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad("servicio"), uid(7), ESCRITURA_CONDUCTOR)


def test_m4_pasa_solo_en_las_lecturas_que_le_corresponden():
    verificar_acceso(identidad(ROL_M1_UBICACION), uid(7), LECTURA_CONDUCTOR_M4)

    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad(ROL_M1_UBICACION), uid(7), LECTURA_CONDUCTOR)

    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad(ROL_M1_UBICACION), uid(7), ESCRITURA_CONDUCTOR)


def test_un_rol_no_admitido_lanza_rol_no_autorizado():
    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad("admin"), uid(7), LECTURA_CONDUCTOR)


def test_sin_roles_lanza_rol_no_autorizado():
    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad(), uid(7), LECTURA_CONDUCTOR)


def test_el_conductor_con_rol_no_admitido_lanza_rol_no_autorizado():
    with pytest.raises(RolNoAutorizado):
        verificar_acceso(identidad("conductor", id_conductor=uid(7)), uid(7), {"servicio"})


# --- verificar_acceso: varios roles ---


@pytest.mark.parametrize(
    "roles",
    [("conductor", "operador"), ("operador", "conductor")],
    ids=["conductor-primero", "operador-primero"],
)
def test_operador_y_conductor_juntos_no_quedan_limitados_por_el_id(roles):
    verificar_acceso(identidad(*roles, id_conductor=uid(7)), uid(99), LECTURA_CONDUCTOR)


def test_conductor_y_servicio_pasa_por_el_rol_servicio_aunque_sea_otro_id():
    verificar_acceso(
        identidad("conductor", "servicio", id_conductor=uid(7)), uid(99), LECTURA_CONDUCTOR
    )


# --- verificar_rol: operaciones sin id de conductor ---


@pytest.mark.parametrize("rol", ["operador", "servicio", ROL_M1_UBICACION])
def test_listar_conductores_admite_operador_servicio_y_m4(rol):
    verificar_rol(identidad(rol), ROLES_LISTAR_CONDUCTORES)


def test_listar_conductores_rechaza_al_conductor():
    with pytest.raises(RolNoAutorizado):
        verificar_rol(identidad("conductor", id_conductor=uid(7)), ROLES_LISTAR_CONDUCTORES)


def test_el_alta_de_conductor_admite_solo_al_operador():
    verificar_rol(identidad("operador"), ROLES_ALTA_CONDUCTOR)


@pytest.mark.parametrize("rol", ["conductor", "servicio"])
def test_el_alta_de_conductor_rechaza_al_conductor_y_al_servicio(rol):
    with pytest.raises(RolNoAutorizado):
        verificar_rol(identidad(rol), ROLES_ALTA_CONDUCTOR)


def test_verificar_rol_pasa_si_alguno_de_varios_roles_esta_admitido():
    verificar_rol(identidad("conductor", "operador"), ROLES_LISTAR_CONDUCTORES)


def test_verificar_rol_sin_roles_lanza_rol_no_autorizado():
    with pytest.raises(RolNoAutorizado):
        verificar_rol(identidad(), ROLES_ALTA_CONDUCTOR)


def test_m5_puede_recibir_ofertas_y_m2_no():
    verificar_rol(identidad(ROL_M1_SOLICITUD), ROLES_RECIBIR_OFERTAS)

    with pytest.raises(RolNoAutorizado):
        verificar_rol(identidad(ROL_M1_CLIENTES), ROLES_RECIBIR_OFERTAS)


def test_m2_puede_calificar_y_m5_no():
    verificar_rol(identidad(ROL_M1_CLIENTES), ROLES_CALIFICAR_CONDUCTOR)

    with pytest.raises(RolNoAutorizado):
        verificar_rol(identidad(ROL_M1_SOLICITUD), ROLES_CALIFICAR_CONDUCTOR)
