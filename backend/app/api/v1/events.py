"""
PrahariPay Events API
Server-Sent Events (SSE) endpoint so the dashboard receives live transaction
notifications the moment a mobile sync lands on the backend.
"""

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.core.deps import get_sse_user
from app.db.models import User
from app.services.event_bus import event_stream, subscribe

router = APIRouter()


@router.get("/events/stream")
async def transaction_stream(
    current_user: User = Depends(get_sse_user),
):
    """
    SSE endpoint — keep-alive stream per authenticated dashboard session.
    The client connects once; the server pushes 'new_transaction' events
    as JSON whenever the mobile app syncs while the phone comes online.

    Auth: JWT Bearer token required (same as any other protected route).
    Scope: events are user-scoped — you only receive your own transactions.
    """
    q = subscribe(current_user.id)

    return StreamingResponse(
        event_stream(current_user.id, q),
        media_type="text/event-stream",
        headers={
            # Disable buffering so the browser receives events immediately
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
            # Allow the dashboard origin to receive this stream
            "Access-Control-Allow-Origin": "*",
        },
    )
