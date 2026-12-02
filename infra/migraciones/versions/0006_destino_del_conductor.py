"""Destino del conductor ocupado, hacia el que se mueve su ubicación simulada."""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("conductor", sa.Column("destino_latitud", sa.Float(), nullable=True))
    op.add_column("conductor", sa.Column("destino_longitud", sa.Float(), nullable=True))
    op.create_check_constraint(
        "destino_valido",
        "conductor",
        "(destino_latitud IS NULL AND destino_longitud IS NULL) OR "
        "(destino_latitud IS NOT NULL AND destino_longitud IS NOT NULL "
        "AND destino_latitud BETWEEN -90 AND 90 AND destino_longitud BETWEEN -180 AND 180)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_conductor_destino_valido"), "conductor", type_="check")
    op.drop_column("conductor", "destino_longitud")
    op.drop_column("conductor", "destino_latitud")
