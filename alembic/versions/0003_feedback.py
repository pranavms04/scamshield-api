"""feedback table

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-01
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "feedback",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("category", sa.Enum("general", "bug", "idea", "result", name="feedbackcategory",
                                      native_enum=False, length=10, create_constraint=True), nullable=False),
        sa.Column("rating", sa.SmallInteger),
        sa.Column("helpful", sa.Boolean),
        sa.Column("verdict", sa.Enum("likely_safe", "suspicious", "high_risk", name="verdict_feedback",
                                     native_enum=False, length=12, create_constraint=True)),
        sa.Column("message", sa.Text),
        sa.Column("page", sa.String(200)),
        sa.Column("contact_email", sa.String(254)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("rating IS NULL OR rating BETWEEN 1 AND 5", name="ck_feedback_rating"),
    )
    op.create_index("ix_feedback_user_id", "feedback", ["user_id"])
    op.create_index("ix_feedback_category", "feedback", ["category"])
    op.create_index("ix_feedback_created_at", "feedback", ["created_at"])


def downgrade() -> None:
    op.drop_table("feedback")
