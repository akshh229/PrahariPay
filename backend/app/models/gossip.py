"""
Pydantic schemas for gossip protocol.
"""

from typing import Optional

from pydantic import BaseModel, Field


class GossipPayload(BaseModel):
    message_id: str = Field(min_length=1, max_length=120)
    transaction_id: str = Field(min_length=1, max_length=120)
    source_peer_id: str = Field(min_length=1, max_length=120)
    payload: str = Field(max_length=4096)
    hops: int = Field(default=0, ge=0)


class GossipResponse(BaseModel):
    status: str
    message_id: str
    propagated: bool
    hops: int


class GossipStats(BaseModel):
    total_messages: int
    unique_transactions: int
    avg_hops: Optional[float] = None
