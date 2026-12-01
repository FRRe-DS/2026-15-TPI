"""Outbox de avisos a M4: estado operativo y ubicación de cada conductor."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "aviso_m4",
        sa.Column(
            "id_aviso", sa.Uuid(), nullable=False, server_default=sa.text("gen_random_uuid()")
        ),
        sa.Column("id_evento", sa.Uuid(), nullable=False),
        sa.Column("id_conductor", sa.Uuid(), nullable=False),
        sa.Column("tipo", sa.String(length=20), nullable=False),
        sa.Column(
            "estado", sa.String(length=12), nullable=False, server_default=sa.text("'PENDIENTE'")
        ),
        sa.Column("contenido", postgresql.JSONB(), nullable=False),
        sa.Column("ocurrido_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column("intentos", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("proximo_intento", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reservado_hasta", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ultimo_error", sa.String(length=500), nullable=True),
        sa.Column(
            "fecha_alta", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "fecha_act", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.ForeignKeyConstraint(
            ["id_conductor"],
            ["conductor.id_conductor"],
            name="fk_aviso_m4_conductor",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "tipo IN ('ESTADO_OPERATIVO', 'UBICACION')", name=op.f("ck_aviso_m4_tipo")
        ),
        sa.CheckConstraint(
            "estado IN ('PENDIENTE', 'ENVIADO', 'DESCARTADO', 'FALLIDO')",
            name=op.f("ck_aviso_m4_estado"),
        ),
        sa.CheckConstraint("intentos >= 0", name=op.f("ck_aviso_m4_intentos")),
        sa.PrimaryKeyConstraint("id_aviso", name="pk_aviso_m4"),
    )
    op.create_index(
        "uq_aviso_m4_pendiente",
        "aviso_m4",
        ["id_conductor", "tipo"],
        unique=True,
        postgresql_where=sa.text("estado = 'PENDIENTE'"),
    )
    op.create_index(
        "ix_aviso_m4_proximo_intento",
        "aviso_m4",
        ["proximo_intento"],
        postgresql_where=sa.text("estado = 'PENDIENTE'"),
    )
    op.create_index("ix_aviso_m4_id_conductor", "aviso_m4", ["id_conductor"])


def downgrade() -> None:
    op.drop_index("ix_aviso_m4_id_conductor", table_name="aviso_m4")
    op.drop_index("ix_aviso_m4_proximo_intento", table_name="aviso_m4")
    op.drop_index("uq_aviso_m4_pendiente", table_name="aviso_m4")
    op.drop_table("aviso_m4")
