"""external scam listings (phishing feeds, trusted lists)

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-02
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "external_listings",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("entity_id", sa.Integer, sa.ForeignKey("entities.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source", sa.String(80), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("threat", sa.String(40)),
        sa.Column("reference", sa.String(500)),
        sa.Column("last_seen", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("entity_id", "source", name="uq_listing_entity_source"),
    )
    op.create_index("ix_external_listings_entity_id", "external_listings", ["entity_id"])
    op.create_index("ix_external_listings_expires_at", "external_listings", ["expires_at"])
    op.create_index("ix_external_listings_created_at", "external_listings", ["created_at"])


def downgrade() -> None:
    op.drop_table("external_listings")
