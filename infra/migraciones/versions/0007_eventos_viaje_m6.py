"""Eventos de viaje de M6 procesados y viaje activo del conductor."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("conductor", sa.Column("id_viaje_activo", sa.Uuid(), nullable=True))
    op.add_column("conductor", sa.Column("solicitud_viaje_activo", sa.Uuid(), nullable=True))
    op.create_index("ix_conductor_id_viaje_activo", "conductor", ["id_viaje_activo"])

    op.create_table(
        "evento_viaje_m6",
        sa.Column(
            "id_evento_procesado",
            sa.Uuid(),
            nullable=False,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("event_id", sa.Uuid(), nullable=False),
        sa.Column("tipo", sa.String(length=40), nullable=False),
        sa.Column("trip_id", sa.Uuid(), nullable=False),
        sa.Column("request_id", sa.Uuid(), nullable=True),
        sa.Column("driver_id", sa.Uuid(), nullable=False),
        sa.Column("payload", postgresql.JSONB(), nullable=False),
        sa.Column("ocurrido_en", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "procesado_en",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id_evento_procesado", name="pk_evento_viaje_m6"),
        sa.UniqueConstraint("event_id", name="uq_evento_viaje_m6_event_id"),
    )
    op.create_index("ix_evento_viaje_m6_trip_id", "evento_viaje_m6", ["trip_id"])
    op.create_index("ix_evento_viaje_m6_driver_id", "evento_viaje_m6", ["driver_id"])


def downgrade() -> None:
    op.drop_index("ix_evento_viaje_m6_driver_id", table_name="evento_viaje_m6")
    op.drop_index("ix_evento_viaje_m6_trip_id", table_name="evento_viaje_m6")
    op.drop_table("evento_viaje_m6")
    op.drop_index("ix_conductor_id_viaje_activo", table_name="conductor")
    op.drop_column("conductor", "solicitud_viaje_activo")
    op.drop_column("conductor", "id_viaje_activo")
