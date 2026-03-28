"""
PrahariPay Event Bus
In-memory pub/sub for Server-Sent Events (SSE).
When a transaction is synced, the bus broadcasts it to all
connected dashboard subscribers for that user.
"""

import asyncio
import json
from collections import defaultdict
from typing import AsyncGenerator

# user_id -> list of asyncio.Queue (one per SSE connection)
_subscribers: dict[str, list[asyncio.Queue]] = defaultdict(list)


def subscribe(user_id: str) -> asyncio.Queue:
    """Register a new SSE queue for a user. Returns the queue."""
    q: asyncio.Queue = asyncio.Queue(maxsize=64)
    _subscribers[user_id].append(q)
    return q


def unsubscribe(user_id: str, q: asyncio.Queue) -> None:
    """Remove a queue when the SSE connection closes."""
    try:
        _subscribers[user_id].remove(q)
    except ValueError:
        pass


async def publish(user_id: str, event_type: str, data: dict) -> None:
    """Push an event to every connected SSE queue for that user."""
    payload = json.dumps({"type": event_type, "data": data}, default=str)
    dead: list[asyncio.Queue] = []
    for q in list(_subscribers.get(user_id, [])):
        try:
            q.put_nowait(payload)
        except asyncio.QueueFull:
            dead.append(q)
    for q in dead:
        unsubscribe(user_id, q)


async def event_stream(user_id: str, q: asyncio.Queue) -> AsyncGenerator[str, None]:
    """
    Async generator that yields SSE-formatted messages.
    Sends a heartbeat comment every 15 s to keep the connection alive.
    """
    try:
        while True:
            try:
                payload = await asyncio.wait_for(q.get(), timeout=15.0)
                yield f"data: {payload}\n\n"
            except asyncio.TimeoutError:
                # SSE heartbeat — keeps proxies/browsers from closing the pipe
                yield ": heartbeat\n\n"
    finally:
        unsubscribe(user_id, q)
