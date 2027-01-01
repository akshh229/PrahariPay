"""Initial PrahariPay schema baseline.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2027-01-01 00:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("username", sa.String(length=100), nullable=False),
        sa.Column("hashed_password", sa.String(length=255), nullable=False),
        sa.Column("ppay_id", sa.String(length=120), nullable=True),
        sa.Column("auth_version", sa.Integer(), server_default="0", nullable=False),
        sa.Column("public_key", sa.Text(), nullable=True),
        sa.Column("balance", sa.Numeric(precision=16, scale=2, asdecimal=False), nullable=True),
        sa.Column("offline_credit_limit", sa.Numeric(precision=16, scale=2, asdecimal=False), nullable=True),
        sa.Column("offline_spent", sa.Numeric(precision=16, scale=2, asdecimal=False), server_default="0", nullable=False),
        sa.Column("trust_score", sa.Float(), nullable=True),
        sa.Column("is_merchant", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_users_ppay_id", "users", ["ppay_id"], unique=True)
    op.create_index("ix_users_username", "users", ["username"], unique=True)

    op.create_table(
        "transactions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("transaction_id", sa.String(), nullable=False),
        sa.Column("sender_id", sa.String(), nullable=False),
        sa.Column("receiver_id", sa.String(), nullable=False),
        sa.Column("merchant_id", sa.String(), nullable=True),
        sa.Column("invoice_id", sa.String(), nullable=True),
        sa.Column("amount", sa.Numeric(precision=16, scale=2, asdecimal=False), nullable=False),
        sa.Column("timestamp", sa.DateTime(), nullable=False),
        sa.Column("token_id", sa.String(), nullable=False),
        sa.Column("signature", sa.Text(), nullable=False),
        sa.Column("propagated_to_peers", sa.Integer(), nullable=True),
        sa.Column("synced", sa.Boolean(), nullable=True),
        sa.Column("risk_score", sa.Float(), nullable=True),
        sa.Column("classification", sa.String(), nullable=True),
        sa.Column("risk_flags", sa.Text(), nullable=True),
        sa.Column("category", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_transactions_category", "transactions", ["category"], unique=False)
    op.create_index("ix_transactions_merchant_id", "transactions", ["merchant_id"], unique=False)
    op.create_index("ix_transactions_receiver_id", "transactions", ["receiver_id"], unique=False)
    op.create_index("ix_transactions_sender_id", "transactions", ["sender_id"], unique=False)
    op.create_index("ix_transactions_timestamp", "transactions", ["timestamp"], unique=False)
    op.create_index("ix_transactions_token_id", "transactions", ["token_id"], unique=False)
    op.create_index("ix_transactions_transaction_id", "transactions", ["transaction_id"], unique=True)

    op.create_table(
        "budget_thresholds",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("monthly_limit", sa.Numeric(precision=16, scale=2, asdecimal=False), nullable=False),
        sa.Column("alert_enabled", sa.Boolean(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "category"),
    )
    op.create_index("ix_budget_thresholds_user_id", "budget_thresholds", ["user_id"], unique=False)

    op.create_table(
        "spend_snapshots",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("period_type", sa.String(), nullable=False),
        sa.Column("period_start", sa.DateTime(), nullable=False),
        sa.Column("category", sa.String(), nullable=False),
        sa.Column("total_amount", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_spend_snapshots_user_id", "spend_snapshots", ["user_id"], unique=False)

    op.create_table(
        "used_tokens",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("token_id", sa.String(), nullable=False),
        sa.Column("transaction_id", sa.String(), nullable=False),
        sa.Column("used_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_used_tokens_token_id", "used_tokens", ["token_id"], unique=True)

    op.create_table(
        "guardians",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("guardian_id", sa.String(), nullable=False),
        sa.Column("guardian_name", sa.String(), nullable=True),
        sa.Column("status", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_guardians_guardian_id", "guardians", ["guardian_id"], unique=False)
    op.create_index("ix_guardians_user_id", "guardians", ["user_id"], unique=False)

    op.create_table(
        "recovery_requests",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=True),
        sa.Column("approvals", sa.Integer(), nullable=True),
        sa.Column("required_approvals", sa.Integer(), nullable=True),
        sa.Column("new_public_key", sa.Text(), nullable=True),
        sa.Column("claim_digest", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("expires_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_recovery_requests_user_id", "recovery_requests", ["user_id"], unique=False)

    op.create_table(
        "recovery_approvals",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("recovery_id", sa.String(), nullable=False),
        sa.Column("guardian_id", sa.String(), nullable=False),
        sa.Column("approved_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["recovery_id"], ["recovery_requests.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("recovery_id", "guardian_id"),
    )
    op.create_index("ix_recovery_approvals_recovery_id", "recovery_approvals", ["recovery_id"], unique=False)

    op.create_table(
        "gossip_messages",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("message_id", sa.String(), nullable=False),
        sa.Column("transaction_id", sa.String(), nullable=False),
        sa.Column("source_peer_id", sa.String(), nullable=False),
        sa.Column("payload", sa.Text(), nullable=False),
        sa.Column("hops", sa.Integer(), nullable=True),
        sa.Column("received_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_gossip_messages_message_id", "gossip_messages", ["message_id"], unique=True)
    op.create_index("ix_gossip_messages_transaction_id", "gossip_messages", ["transaction_id"], unique=False)

    op.create_table(
        "loan_applications",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("partner", sa.String(), nullable=False),
        sa.Column("requested_amount", sa.Float(), nullable=False),
        sa.Column("requested_tenor_months", sa.Integer(), nullable=False),
        sa.Column("confidence_score", sa.Integer(), nullable=False),
        sa.Column("confidence_band", sa.String(), nullable=False),
        sa.Column("lookback_period_months", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=True),
        sa.Column("updated_at", sa.DateTime(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_loan_applications_partner", "loan_applications", ["partner"], unique=False)
    op.create_index("ix_loan_applications_status", "loan_applications", ["status"], unique=False)
    op.create_index("ix_loan_applications_user_id", "loan_applications", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_table("loan_applications")
    op.drop_table("gossip_messages")
    op.drop_table("recovery_approvals")
    op.drop_table("recovery_requests")
    op.drop_table("guardians")
    op.drop_table("used_tokens")
    op.drop_table("spend_snapshots")
    op.drop_table("budget_thresholds")
    op.drop_table("transactions")
    op.drop_table("users")
