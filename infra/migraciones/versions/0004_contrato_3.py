"""Modelo de datos del contrato 3.0.0: ofertas de M5 y calificaciones."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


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
            "tipo_vehiculo IN ('AUTO', 'MOTO')", name=op.f("ck_solicitud_tipo_vehiculo")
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
        sa.CheckConstraint("puntaje BETWEEN 1 AND 5", name=op.f("ck_calificacion_puntaje")),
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
            name=op.f("ck_calificacion_cliente_puntaje_cli"),
        ),
        sa.CheckConstraint(
            "comentario_cli IS NULL OR char_length(comentario_cli) <= 500",
            name=op.f("ck_calificacion_cliente_comentario_cli_longitud"),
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


def _crear_solicitud_legacy() -> None:
    op.create_table(
        "solicitud",
        sa.Column(
            "id_solicitud",
            sa.Uuid(),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("id_conductor", sa.Uuid(), nullable=False),
        sa.Column("id_viaje", sa.Uuid(), nullable=True),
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
            "estado IN ('PENDIENTE', 'ACEPTADO', 'RECHAZADO', 'VENCIDA')",
            name=op.f("ck_solicitud_estado"),
        ),
        sa.CheckConstraint(
            "respuesta IS NULL OR respuesta IN ('ACEPTADO', 'RECHAZADO')",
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
            "(estado IN ('ACEPTADO', 'RECHAZADO')) = (respuesta IS NOT NULL)",
            name=op.f("ck_solicitud_respuesta_obligatoria"),
        ),
        sa.PrimaryKeyConstraint("id_solicitud", name="pk_solicitud"),
    )
    op.create_index(
        "ix_solicitud_id_conductor_estado", "solicitud", ["id_conductor", "estado"]
    )


def upgrade() -> None:
    op.drop_table("solicitud")
    _crear_solicitud_3()
    _crear_calificaciones()


def downgrade() -> None:
    op.drop_index("ix_calificacion_cliente_id_conductor", table_name="calificacion_cliente")
    op.drop_table("calificacion_cliente")
    op.drop_index("ix_calificacion_id_conductor", table_name="calificacion")
    op.drop_table("calificacion")
    op.drop_index("ix_solicitud_id_conductor_estado", table_name="solicitud")
    op.drop_table("solicitud")
    _crear_solicitud_legacy()
