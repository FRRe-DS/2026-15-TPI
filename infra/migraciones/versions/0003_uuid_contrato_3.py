"""IDs UUID en todo el esquema y modelo de datos del contrato 3.0.0."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

from app.infraestructura.db.ids import id_uuid_legacy

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

MAPA = "uuid_mapeo"

COLUMNAS_ID: tuple[tuple[str, str, str], ...] = (
    ("conductor", "id_conductor", "conductor"),
    ("vehiculo", "id_vehiculo", "vehiculo"),
    ("vehiculo_tipo_servicio", "id_vehiculo_tipo_servicio", "vehiculo_tipo_servicio"),
    ("documento_conductor", "id_documento", "documento_conductor"),
    ("vehiculo_documento", "id_documento", "vehiculo_documento"),
    ("habilitacion_evento_conductor", "id_evento", "habilitacion_evento_conductor"),
    ("habilitacion_evento_vehiculo", "id_evento", "habilitacion_evento_vehiculo"),
    ("vehiculo", "id_conductor", "conductor"),
    ("conductor", "id_vehiculo_activo", "vehiculo"),
    ("vehiculo_tipo_servicio", "id_vehiculo", "vehiculo"),
    ("documento_conductor", "id_conductor", "conductor"),
    ("vehiculo_documento", "id_vehiculo", "vehiculo"),
    ("habilitacion_evento_conductor", "id_conductor", "conductor"),
    ("habilitacion_evento_conductor", "id_operador", "operador"),
    ("habilitacion_evento_vehiculo", "id_vehiculo", "vehiculo"),
    ("habilitacion_evento_vehiculo", "id_operador", "operador"),
)

PRIMARIAS: tuple[tuple[str, str], ...] = (
    ("conductor", "id_conductor"),
    ("vehiculo", "id_vehiculo"),
    ("vehiculo_tipo_servicio", "id_vehiculo_tipo_servicio"),
    ("documento_conductor", "id_documento"),
    ("vehiculo_documento", "id_documento"),
    ("habilitacion_evento_conductor", "id_evento"),
    ("habilitacion_evento_vehiculo", "id_evento"),
)

CON_ORDEN_DE_REGISTRO: tuple[str, ...] = (
    "conductor",
    "habilitacion_evento_conductor",
    "habilitacion_evento_vehiculo",
)

FORANEAS: tuple[tuple[str, str, str, str, str], ...] = (
    ("fk_vehiculo_conductor", "vehiculo", "id_conductor", "conductor", "CASCADE"),
    (
        "fk_conductor_vehiculo_activo",
        "conductor",
        "id_vehiculo_activo",
        "vehiculo",
        "SET NULL",
    ),
    (
        "fk_documento_conductor_conductor",
        "documento_conductor",
        "id_conductor",
        "conductor",
        "CASCADE",
    ),
    (
        "fk_habilitacion_evento_conductor_conductor",
        "habilitacion_evento_conductor",
        "id_conductor",
        "conductor",
        "RESTRICT",
    ),
    (
        "fk_vehiculo_tipo_servicio_vehiculo",
        "vehiculo_tipo_servicio",
        "id_vehiculo",
        "vehiculo",
        "CASCADE",
    ),
    (
        "fk_habilitacion_evento_vehiculo_vehiculo",
        "habilitacion_evento_vehiculo",
        "id_vehiculo",
        "vehiculo",
        "RESTRICT",
    ),
    (
        "fk_vehiculo_documento_vehiculo",
        "vehiculo_documento",
        "id_vehiculo",
        "vehiculo",
        "RESTRICT",
    ),
)

FORANEA_SOLICITUD = ("fk_solicitud_conductor", "solicitud", "id_conductor", "conductor", "RESTRICT")

INDICES: tuple[tuple[str, str, str], ...] = (
    ("ix_conductor_id_vehiculo_activo", "conductor", "id_vehiculo_activo"),
    ("ix_vehiculo_id_conductor", "vehiculo", "id_conductor"),
    ("ix_documento_conductor_id_conductor", "documento_conductor", "id_conductor"),
    (
        "ix_habilitacion_evento_conductor_id_conductor",
        "habilitacion_evento_conductor",
        "id_conductor",
    ),
    (
        "ix_habilitacion_evento_vehiculo_id_vehiculo",
        "habilitacion_evento_vehiculo",
        "id_vehiculo",
    ),
    ("ix_vehiculo_documento_id_vehiculo", "vehiculo_documento", "id_vehiculo"),
)

ESTADOS_SOLICITUD_ANTIGUOS = "'PENDIENTE', 'ACEPTADO', 'RECHAZADO', 'VENCIDA'"
RESPUESTAS_SOLICITUD_ANTIGUAS = "'ACEPTADO', 'RECHAZADO'"


def _ejecutar(sql: str, parametros: dict[str, object] | None = None) -> None:
    op.get_bind().execute(sa.text(sql), parametros or {})


def _crear_mapa() -> None:
    op.create_table(
        MAPA,
        sa.Column("tabla", sa.String(length=60), nullable=False),
        sa.Column("id_antiguo", sa.BigInteger(), nullable=False),
        sa.Column("id_nuevo", sa.Uuid(), nullable=False),
        sa.PrimaryKeyConstraint("tabla", "id_antiguo", name="pk_uuid_mapeo"),
    )
    conexion = op.get_bind()
    consultas: tuple[tuple[str, str, str], ...] = (
        ("conductor", "conductor", "id_conductor"),
        ("vehiculo", "vehiculo", "id_vehiculo"),
        ("vehiculo_tipo_servicio", "vehiculo_tipo_servicio", "id_vehiculo_tipo_servicio"),
        ("documento_conductor", "documento_conductor", "id_documento"),
        ("vehiculo_documento", "vehiculo_documento", "id_documento"),
        ("habilitacion_evento_conductor", "habilitacion_evento_conductor", "id_evento"),
        ("habilitacion_evento_vehiculo", "habilitacion_evento_vehiculo", "id_evento"),
        ("operador", "habilitacion_evento_conductor", "id_operador"),
        ("operador", "habilitacion_evento_vehiculo", "id_operador"),
    )
    for origen, tabla, columna in consultas:
        ids = conexion.execute(
            sa.text(
                f"SELECT DISTINCT {columna} FROM {tabla} "
                f"WHERE {columna} IS NOT NULL AND NOT EXISTS "
                f"(SELECT 1 FROM {MAPA} WHERE tabla = :origen "
                f"AND id_antiguo = {tabla}.{columna})"
            ),
            {"origen": origen},
        ).scalars()
        for id_antiguo in ids:
            conexion.execute(
                sa.text(
                    f"INSERT INTO {MAPA} (tabla, id_antiguo, id_nuevo) "
                    "VALUES (:tabla, :id_antiguo, :id_nuevo)"
                ),
                {
                    "tabla": origen,
                    "id_antiguo": id_antiguo,
                    "id_nuevo": id_uuid_legacy(origen, int(id_antiguo)),
                },
            )


def _registrar_uuids_nuevos() -> None:
    origenes: list[str] = []
    for _, _, origen in COLUMNAS_ID:
        if origen not in origenes:
            origenes.append(origen)
    for origen in origenes:
        selecciones = " UNION ".join(
            f"SELECT t.{columna} AS id_nuevo FROM {tabla} t "
            f"WHERE t.{columna} IS NOT NULL"
            for tabla, columna, origen_columna in COLUMNAS_ID
            if origen_columna == origen
        )
        _ejecutar(
            f"WITH valores AS ({selecciones}), base AS ("
            f"SELECT COALESCE(MAX(id_antiguo), 0) AS maximo FROM {MAPA} "
            "WHERE tabla = :origen) "
            f"INSERT INTO {MAPA} (tabla, id_antiguo, id_nuevo) "
            "SELECT :origen, base.maximo + row_number() "
            "OVER (ORDER BY valores.id_nuevo::text), valores.id_nuevo "
            "FROM valores CROSS JOIN base "
            "WHERE NOT EXISTS (SELECT 1 FROM uuid_mapeo m "
            "WHERE m.tabla = :origen AND m.id_nuevo = valores.id_nuevo)",
            {"origen": origen},
        )


def _convertir_ids(hacia_uuid: bool) -> None:
    for tabla, columna, origen in COLUMNAS_ID:
        temporal = f"{columna}_uuid" if hacia_uuid else f"{columna}_entero"
        tipo = "UUID" if hacia_uuid else "BIGINT"
        destino = "id_nuevo" if hacia_uuid else "id_antiguo"
        condicion = (
            f"m.id_antiguo = t.{columna}" if hacia_uuid else f"m.id_nuevo = t.{columna}"
        )
        _ejecutar(f"ALTER TABLE {tabla} ADD COLUMN {temporal} {tipo}")
        if hacia_uuid and (tabla, columna) in PRIMARIAS:
            _ejecutar(f"ALTER TABLE {tabla} ALTER COLUMN {temporal} SET DEFAULT gen_random_uuid()")
        _ejecutar(
            f"UPDATE {tabla} AS t SET {temporal} = m.{destino} "
            f"FROM {MAPA} AS m WHERE m.tabla = :origen AND {condicion}",
            {"origen": origen},
        )
        _ejecutar(f"ALTER TABLE {tabla} DROP COLUMN {columna}")
        _ejecutar(f"ALTER TABLE {tabla} RENAME COLUMN {temporal} TO {columna}")
        if not hacia_uuid and (tabla, columna) in PRIMARIAS:
            _ejecutar(f"ALTER TABLE {tabla} ALTER COLUMN {columna} SET NOT NULL")
            _ejecutar(
                f"ALTER TABLE {tabla} ALTER COLUMN {columna} "
                "ADD GENERATED BY DEFAULT AS IDENTITY"
            )
            _ejecutar(
                f"SELECT setval(pg_get_serial_sequence('{tabla}', '{columna}'), "
                f"COALESCE((SELECT MAX({columna}) FROM {tabla}), 0) + 1, false)"
            )


def _agregar_numero_registro() -> None:
    for tabla in CON_ORDEN_DE_REGISTRO:
        _ejecutar(
            f"ALTER TABLE {tabla} "
            "ADD COLUMN numero_registro BIGINT GENERATED BY DEFAULT AS IDENTITY"
        )


def _quitar_numero_registro() -> None:
    for tabla in CON_ORDEN_DE_REGISTRO:
        _ejecutar(f"ALTER TABLE {tabla} DROP COLUMN numero_registro")


def _drop_foraneas() -> None:
    inspector = sa.inspect(op.get_bind())
    for nombre, tabla, _, _, _ in (*FORANEAS, FORANEA_SOLICITUD):
        if not inspector.has_table(tabla):
            continue
        if any(fk["name"] == nombre for fk in inspector.get_foreign_keys(tabla)):
            op.drop_constraint(nombre, tabla, type_="foreignkey")


def _crear_foraneas() -> None:
    for nombre, tabla, columna, referida, accion in FORANEAS:
        op.create_foreign_key(
            nombre,
            tabla,
            referida,
            [columna],
            ["id_conductor" if referida == "conductor" else "id_vehiculo"],
            ondelete=accion,
        )


def _drop_indices() -> None:
    for nombre, tabla, _ in INDICES:
        op.drop_index(nombre, table_name=tabla)


def _crear_indices() -> None:
    for nombre, tabla, columna in INDICES:
        op.create_index(nombre, tabla, [columna])


def _crear_primarias() -> None:
    for tabla, columna in PRIMARIAS:
        op.create_primary_key(f"pk_{tabla}", tabla, [columna])


def _crear_solicitud_legacy() -> None:
    op.create_table(
        "solicitud",
        sa.Column("id_solicitud", sa.BigInteger(), sa.Identity(), primary_key=True),
        sa.Column("id_conductor", sa.BigInteger(), nullable=False),
        sa.Column("id_viaje", sa.BigInteger(), nullable=True),
        sa.Column(
            "estado",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDIENTE'"),
        ),
        sa.Column("vence_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("respuesta", sa.String(length=20), nullable=True),
        sa.Column("hora_rta", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "fecha_alta",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["id_conductor"],
            ["conductor.id_conductor"],
            name="fk_solicitud_conductor",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            f"estado IN ({ESTADOS_SOLICITUD_ANTIGUOS})", name=op.f("ck_solicitud_estado")
        ),
        sa.CheckConstraint(
            f"respuesta IS NULL OR respuesta IN ({RESPUESTAS_SOLICITUD_ANTIGUAS})",
            name=op.f("ck_solicitud_respuesta"),
        ),
        sa.CheckConstraint(
            "(respuesta IS NULL AND hora_rta IS NULL) OR "
            "(respuesta IS NOT NULL AND hora_rta IS NOT NULL)",
            name=op.f("ck_solicitud_respuesta_y_hora_juntas"),
        ),
        sa.CheckConstraint(
            "respuesta IS NULL OR estado = respuesta",
            name=op.f("ck_solicitud_estado_coincide_con_respuesta"),
        ),
        sa.CheckConstraint(
            f"(estado IN ({RESPUESTAS_SOLICITUD_ANTIGUAS})) = (respuesta IS NOT NULL)",
            name=op.f("ck_solicitud_respuesta_obligatoria"),
        ),
    )
    op.create_index(
        "ix_solicitud_id_conductor_estado", "solicitud", ["id_conductor", "estado"]
    )


def _crear_solicitud_3() -> None:
    op.create_table(
        "solicitud",
        sa.Column(
            "oferta_id",
            sa.Uuid(),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("solicitud_id", sa.Uuid(), nullable=False),
        sa.Column("id_conductor", sa.Uuid(), nullable=False),
        sa.Column("tipo_vehiculo", sa.String(length=10), nullable=False),
        sa.Column("origen_latitud", sa.Float(), nullable=False),
        sa.Column("origen_longitud", sa.Float(), nullable=False),
        sa.Column("destino_latitud", sa.Float(), nullable=False),
        sa.Column("destino_longitud", sa.Float(), nullable=False),
        sa.Column(
            "estado",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'PENDIENTE'"),
        ),
        sa.Column("vence_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "fecha_alta",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["id_conductor"],
            ["conductor.id_conductor"],
            name="fk_solicitud_conductor",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "tipo_vehiculo IN ('AUTO', 'MOTO')",
            name=op.f("ck_solicitud_tipo_vehiculo"),
        ),
        sa.CheckConstraint(
            "origen_latitud BETWEEN -90 AND 90 AND origen_longitud BETWEEN -180 AND 180",
            name=op.f("ck_solicitud_origen_rango"),
        ),
        sa.CheckConstraint(
            "destino_latitud BETWEEN -90 AND 90 AND destino_longitud BETWEEN -180 AND 180",
            name=op.f("ck_solicitud_destino_rango"),
        ),
        sa.CheckConstraint(
            "estado IN ('PENDIENTE', 'VENCIDA')", name=op.f("ck_solicitud_estado")
        ),
        sa.PrimaryKeyConstraint("oferta_id", name="pk_solicitud"),
    )
    op.create_index(
        "ix_solicitud_id_conductor_estado", "solicitud", ["id_conductor", "estado"]
    )


def _crear_calificaciones() -> None:
    op.create_table(
        "calificacion",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("id_conductor", sa.Uuid(), nullable=False),
        sa.Column("id_viaje", sa.Uuid(), nullable=False),
        sa.Column("puntaje", sa.Integer(), nullable=False),
        sa.Column(
            "fecha",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["id_conductor"],
            ["conductor.id_conductor"],
            name="fk_calificacion_conductor",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "puntaje BETWEEN 1 AND 5", name=op.f("ck_calificacion_puntaje")
        ),
        sa.UniqueConstraint("id_viaje", name="uq_calificacion_id_viaje"),
        sa.PrimaryKeyConstraint("id", name="pk_calificacion"),
    )
    op.create_index("ix_calificacion_id_conductor", "calificacion", ["id_conductor"])

    op.create_table(
        "calificacion_cliente",
        sa.Column(
            "id_calificacion_cliente",
            sa.Uuid(),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("id_conductor", sa.Uuid(), nullable=False),
        sa.Column("id_viaje", sa.Uuid(), nullable=False),
        sa.Column("id_cliente", sa.Uuid(), nullable=False),
        sa.Column("puntaje_cli", sa.Integer(), nullable=False),
        sa.Column("comentario_cli", sa.Text(), nullable=True),
        sa.Column(
            "fecha",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["id_conductor"],
            ["conductor.id_conductor"],
            name="fk_calificacion_cliente_conductor",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint(
            "puntaje_cli BETWEEN 1 AND 5",
            name=op.f("ck_calificacion_cliente_puntaje"),
        ),
        sa.CheckConstraint(
            "comentario_cli IS NULL OR char_length(comentario_cli) <= 500",
            name=op.f("ck_calificacion_cliente_comentario"),
        ),
        sa.UniqueConstraint(
            "id_conductor", "id_viaje", name="uq_calificacion_cliente_conductor_viaje"
        ),
        sa.PrimaryKeyConstraint(
            "id_calificacion_cliente", name="pk_calificacion_cliente"
        ),
    )
    op.create_index(
        "ix_calificacion_cliente_id_conductor", "calificacion_cliente", ["id_conductor"]
    )


def upgrade() -> None:
    _crear_mapa()
    _drop_foraneas()
    _drop_indices()
    _convertir_ids(hacia_uuid=True)
    _crear_primarias()
    _agregar_numero_registro()
    op.drop_table("solicitud")
    _crear_solicitud_3()
    _crear_calificaciones()
    _crear_foraneas()
    _crear_indices()


def downgrade() -> None:
    _quitar_numero_registro()
    op.drop_index("ix_calificacion_cliente_id_conductor", table_name="calificacion_cliente")
    op.drop_table("calificacion_cliente")
    op.drop_index("ix_calificacion_id_conductor", table_name="calificacion")
    op.drop_table("calificacion")
    _drop_indices()
    op.drop_index("ix_solicitud_id_conductor_estado", table_name="solicitud")
    op.drop_table("solicitud")
    _drop_foraneas()
    _registrar_uuids_nuevos()
    _convertir_ids(hacia_uuid=False)
    _crear_primarias()
    _crear_solicitud_legacy()
    _crear_foraneas()
    _crear_indices()
    op.drop_table(MAPA)
