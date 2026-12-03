"""Migraciones de M3: esquema completo, revisión 0007 y reversibilidad."""

from __future__ import annotations

from pathlib import Path

import pytest
from app.infraestructura.db.modelos import Base
from sqlalchemy import create_engine, inspect, text

RAIZ = Path(__file__).resolve().parents[3]
ALEMBIC_INI = RAIZ / "infra" / "migraciones" / "alembic.ini"
ENV_PY = RAIZ / "infra" / "migraciones" / "env.py"
VERSION_1 = RAIZ / "infra" / "migraciones" / "versions" / "0001_esquema_inicial.py"
VERSION_2 = RAIZ / "infra" / "migraciones" / "versions" / "0002_iteracion2.py"
VERSION_3 = RAIZ / "infra" / "migraciones" / "versions" / "0003_ids_uuid.py"
VERSION_4 = RAIZ / "infra" / "migraciones" / "versions" / "0004_contrato_3.py"
VERSION_5 = RAIZ / "infra" / "migraciones" / "versions" / "0005_avisos_m4.py"
VERSION_6 = RAIZ / "infra" / "migraciones" / "versions" / "0006_destino_del_conductor.py"
VERSION_7 = RAIZ / "infra" / "migraciones" / "versions" / "0007_eventos_viaje_m6.py"
TABLAS = set(Base.metadata.tables)


def test_existen_los_archivos_de_migracion() -> None:
    assert ALEMBIC_INI.is_file()
    assert ENV_PY.is_file()
    assert VERSION_1.is_file()
    assert VERSION_2.is_file()
    assert VERSION_3.is_file()
    assert VERSION_4.is_file()
    assert VERSION_5.is_file()
    assert VERSION_6.is_file()
    assert VERSION_7.is_file()


def test_alembic_ini_no_versiona_credenciales() -> None:
    contenido = ALEMBIC_INI.read_text(encoding="utf-8")
    linea_url = next(
        linea for linea in contenido.splitlines() if linea.strip().startswith("sqlalchemy.url")
    )
    assert linea_url.split("=", 1)[1].strip() == ""


def test_env_py_resuelve_la_url_desde_el_entorno() -> None:
    contenido = ENV_PY.read_text(encoding="utf-8")
    assert "DATABASE_URL" in contenido
    assert "postgresql+psycopg://" not in contenido


@pytest.mark.integration
def test_upgrade_head_crea_el_esquema(base_temporal: str, migrar: object) -> None:
    migrar(base_temporal, "head")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        inspector = inspect(engine)
        tablas = set(inspector.get_table_names())
        assert TABLAS <= tablas
        assert "alembic_version" in tablas
        with engine.connect() as conexion:
            version = conexion.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        assert version == "0007"
    finally:
        engine.dispose()


@pytest.mark.integration
def test_downgrade_base_elimina_el_esquema(
    base_temporal: str, migrar: object, revertir: object
) -> None:
    migrar(base_temporal, "head")  # type: ignore[operator]
    revertir(base_temporal, "base")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        tablas = set(inspect(engine).get_table_names())
    finally:
        engine.dispose()

    assert TABLAS.isdisjoint(tablas)


@pytest.mark.integration
def test_se_puede_volver_a_migrar_despues_del_downgrade(
    base_temporal: str, migrar: object, revertir: object
) -> None:
    migrar(base_temporal, "head")  # type: ignore[operator]
    revertir(base_temporal, "base")  # type: ignore[operator]
    migrar(base_temporal, "head")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        tablas = set(inspect(engine).get_table_names())
    finally:
        engine.dispose()

    assert TABLAS <= tablas


@pytest.mark.integration
def test_0002_migra_los_booleanos_existentes_a_estado(base_temporal: str, migrar: object) -> None:
    migrar(base_temporal, "0001")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    """
                    INSERT INTO conductor
                        (dni, nombre, apellido, telefono, email, conectado, disponible)
                    VALUES
                        ('20000001', 'Des', 'Conectado', '3624000001',
                         'desconectado@m3.local', false, false),
                        ('20000002', 'Dis', 'Ponible', '3624000002',
                         'disponible@m3.local', true, true),
                        ('20000003', 'Con', 'Conectado', '3624000003',
                         'conectado@m3.local', true, false)
                    """
                )
            )
    finally:
        engine.dispose()

    migrar(base_temporal, "head")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.connect() as conexion:
            estados = dict(conexion.execute(text("SELECT dni, estado FROM conductor")).all())
        columnas = {columna["name"] for columna in inspect(engine).get_columns("conductor")}
    finally:
        engine.dispose()

    assert estados == {
        "20000001": "DESCONECTADO",
        "20000002": "DISPONIBLE",
        "20000003": "CONECTADO",
    }
    assert "conectado" not in columnas
    assert "disponible" not in columnas


@pytest.mark.integration
def test_0002_downgrade_reconstruye_los_booleanos(
    base_temporal: str, migrar: object, revertir: object
) -> None:
    migrar(base_temporal, "0002")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    """
                    INSERT INTO conductor
                        (dni, nombre, apellido, telefono, email, estado)
                    VALUES
                        ('20000011', 'Des', 'Conectado', '3624000011',
                         'd1@m3.local', 'DESCONECTADO'),
                        ('20000012', 'Dis', 'Ponible', '3624000012',
                         'd2@m3.local', 'DISPONIBLE'),
                        ('20000013', 'Con', 'Conectado', '3624000013',
                         'd3@m3.local', 'CONECTADO'),
                        ('20000014', 'Ocu', 'Pado', '3624000014',
                         'd4@m3.local', 'OCUPADO')
                    """
                )
            )
    finally:
        engine.dispose()

    revertir(base_temporal, "0001")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.connect() as conexion:
            filas = {
                dni: (conectado, disponible)
                for dni, conectado, disponible in conexion.execute(
                    text("SELECT dni, conectado, disponible FROM conductor")
                )
            }
        columnas = {columna["name"] for columna in inspect(engine).get_columns("conductor")}
    finally:
        engine.dispose()

    assert filas == {
        "20000011": (False, False),
        "20000012": (True, True),
        "20000013": (True, False),
        "20000014": (True, False),
    }
    assert "estado" not in columnas


@pytest.mark.integration
def test_0002_sincroniza_habilitado_con_la_habilitacion_del_vehiculo(
    base_temporal: str, migrar: object
) -> None:
    migrar(base_temporal, "0001")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            id_conductor = conexion.execute(
                text(
                    """
                    INSERT INTO conductor (dni, nombre, apellido, telefono, email)
                    VALUES ('20000021', 'Ana', 'Perez', '3624000021', 'ana@m3.local')
                    RETURNING id_conductor
                    """
                )
            ).scalar_one()
            id_vehiculo = conexion.execute(
                text(
                    """
                    INSERT INTO vehiculo
                        (id_conductor, patente, marca, modelo, anio, tipo, estado_habilitacion)
                    VALUES
                        (:id_conductor, 'AB123CD', 'Toyota', 'Corolla', 2022, 'AUTO', 'APROBADA')
                    RETURNING id_vehiculo
                    """
                ),
                {"id_conductor": id_conductor},
            ).scalar_one()
            conexion.execute(
                text(
                    """
                    INSERT INTO vehiculo_tipo_servicio (id_vehiculo, tipo_servicio, habilitado)
                    VALUES (:id_vehiculo, 'PASAJEROS', false)
                    """
                ),
                {"id_vehiculo": id_vehiculo},
            )
    finally:
        engine.dispose()

    migrar(base_temporal, "head")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.connect() as conexion:
            habilitado = conexion.execute(
                text("SELECT habilitado FROM vehiculo_tipo_servicio")
            ).scalar_one()
    finally:
        engine.dispose()

    assert habilitado is True


@pytest.mark.integration
def test_0003_pasa_los_ids_a_uuid_y_conserva_las_relaciones(
    base_temporal: str, migrar: object
) -> None:
    migrar(base_temporal, "0002")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    """
                    INSERT INTO conductor (dni, nombre, apellido, telefono, email)
                    VALUES ('20000031', 'Ana', 'Perez', '3624000031', 'ana31@m3.local')
                    """
                )
            )
            id_conductor = conexion.execute(
                text("SELECT id_conductor FROM conductor WHERE dni = '20000031'")
            ).scalar_one()
            conexion.execute(
                text(
                    """
                    INSERT INTO vehiculo (id_conductor, patente, marca, modelo, anio, tipo)
                    VALUES (:id, 'AB123CD', 'Fiat', 'Cronos', 2022, 'AUTO')
                    """
                ),
                {"id": id_conductor},
            )
    finally:
        engine.dispose()

    migrar(base_temporal, "head")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.connect() as conexion:
            tipos = {
                (tabla, columna): tipo
                for tabla, columna, tipo in conexion.execute(
                    text(
                        "SELECT table_name, column_name, data_type "
                        "FROM information_schema.columns "
                        "WHERE table_schema = 'public' AND column_name LIKE 'id%'"
                    )
                )
            }
            enlazadas = conexion.execute(
                text(
                    "SELECT count(*) FROM vehiculo v "
                    "JOIN conductor c ON c.id_conductor = v.id_conductor"
                )
            ).scalar_one()
            nuevo = conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email) "
                    "VALUES ('20000032', 'Luis', 'Gomez', '3624000032', 'l32@m3.local') "
                    "RETURNING id_conductor"
                )
            ).scalar_one()
    finally:
        engine.dispose()

    assert tipos, "no se encontraron columnas de id"
    assert {tipo for tipo in tipos.values()} == {"uuid"}
    assert enlazadas == 1
    assert nuevo is not None


@pytest.mark.integration
def test_0003_downgrade_vuelve_a_enteros_con_identidad(
    base_temporal: str, migrar: object, revertir: object
) -> None:
    migrar(base_temporal, "head")  # type: ignore[operator]
    revertir(base_temporal, "0002")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            id_conductor = conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email) "
                    "VALUES ('20000033', 'Eva', 'Ruiz', '3624000033', 'e33@m3.local') "
                    "RETURNING id_conductor"
                )
            ).scalar_one()
            tipo = conexion.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_name = 'conductor' AND column_name = 'id_conductor'"
                )
            ).scalar_one()
    finally:
        engine.dispose()

    assert tipo == "bigint"
    assert isinstance(id_conductor, int)


@pytest.mark.integration
def test_0003_conserva_el_orden_de_los_eventos_con_la_secuencia(
    base_temporal: str, migrar: object
) -> None:
    migrar(base_temporal, "0002")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            id_conductor = conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email) "
                    "VALUES ('20000041', 'Ana', 'Perez', '3624000041', 'a41@m3.local') "
                    "RETURNING id_conductor"
                )
            ).scalar_one()
            for motivo in ("primero", "segundo", "tercero"):
                conexion.execute(
                    text(
                        "INSERT INTO habilitacion_evento_conductor "
                        "(id_conductor, estado_nuevo, accion, motivo, fecha) "
                        "VALUES (:id, 'PENDIENTE', 'ALTA', :motivo, now())"
                    ),
                    {"id": id_conductor, "motivo": motivo},
                )
    finally:
        engine.dispose()

    migrar(base_temporal, "head")  # type: ignore[operator]

    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    "INSERT INTO habilitacion_evento_conductor "
                    "(id_conductor, estado_nuevo, accion, motivo, fecha) "
                    "SELECT id_conductor, 'PENDIENTE', 'ALTA', 'cuarto', now() FROM conductor"
                )
            )
            motivos = (
                conexion.execute(
                    text("SELECT motivo FROM habilitacion_evento_conductor ORDER BY secuencia")
                )
                .scalars()
                .all()
            )
    finally:
        engine.dispose()

    assert motivos == ["primero", "segundo", "tercero", "cuarto"]


@pytest.mark.integration
def test_el_seed_corre_sobre_una_base_migrada_con_datos_previos(
    base_temporal: str, migrar: object, seed_module: object
) -> None:
    migrar(base_temporal, "0002")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email) "
                    "VALUES (:dni, 'Ana', 'Vieja', '3624000042', 'vieja@m3.local')"
                ),
                {"dni": seed_module.DNI_CONDUCTOR_PRUEBA},  # type: ignore[attr-defined]
            )
    finally:
        engine.dispose()
    migrar(base_temporal, "head")  # type: ignore[operator]

    seed_module.cargar_datos(base_temporal)  # type: ignore[attr-defined]

    engine = create_engine(base_temporal)
    try:
        with engine.connect() as conexion:
            cantidad = conexion.execute(
                text("SELECT count(*) FROM conductor WHERE dni = :dni"),
                {"dni": seed_module.DNI_CONDUCTOR_PRUEBA},  # type: ignore[attr-defined]
            ).scalar_one()
    finally:
        engine.dispose()
    assert cantidad == 1


@pytest.mark.integration
def test_0006_el_destino_se_guarda_completo_o_no_se_guarda(
    base_temporal: str, migrar: object
) -> None:
    from sqlalchemy.exc import IntegrityError

    migrar(base_temporal, "head")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    try:
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email, "
                    "destino_latitud, destino_longitud) "
                    "VALUES ('20000051', 'Ana', 'Perez', '3624000051', 'a51@m3.local', "
                    "-27.4, -58.9)"
                )
            )
        with pytest.raises(IntegrityError, match="destino_valido"), engine.begin() as conexion:
            conexion.execute(
                text(
                    "INSERT INTO conductor (dni, nombre, apellido, telefono, email, "
                    "destino_latitud) "
                    "VALUES ('20000052', 'Eva', 'Ruiz', '3624000052', 'e52@m3.local', -27.4)"
                )
            )
    finally:
        engine.dispose()


@pytest.mark.integration
def test_0007_guarda_el_viaje_activo_y_deduplica_los_eventos(
    base_temporal: str, migrar: object
) -> None:
    from sqlalchemy.exc import IntegrityError

    migrar(base_temporal, "head")  # type: ignore[operator]
    engine = create_engine(base_temporal)
    event_id = "11111111-1111-1111-1111-111111111111"
    trip_id = "22222222-2222-2222-2222-222222222222"
    driver_id = "33333333-3333-3333-3333-333333333333"
    try:
        columnas = {columna["name"] for columna in inspect(engine).get_columns("conductor")}
        assert {"id_viaje_activo", "solicitud_viaje_activo"} <= columnas
        with engine.begin() as conexion:
            conexion.execute(
                text(
                    "INSERT INTO evento_viaje_m6 "
                    "(event_id, tipo, trip_id, driver_id, payload, ocurrido_en) "
                    "VALUES (:event_id, 'TripCreated', :trip_id, :driver_id, "
                    "'{}'::jsonb, now())"
                ),
                {"event_id": event_id, "trip_id": trip_id, "driver_id": driver_id},
            )
        with (
            pytest.raises(IntegrityError, match="uq_evento_viaje_m6_event_id"),
            engine.begin() as conexion,
        ):
            conexion.execute(
                text(
                    "INSERT INTO evento_viaje_m6 "
                    "(event_id, tipo, trip_id, driver_id, payload, ocurrido_en) "
                    "VALUES (:event_id, 'TripCreated', gen_random_uuid(), :driver_id, "
                    "'{}'::jsonb, now())"
                ),
                {"event_id": event_id, "driver_id": driver_id},
            )
    finally:
        engine.dispose()
