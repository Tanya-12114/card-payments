from datetime import datetime, timezone


def now() -> datetime:
    """Single time source so tests can fast-forward the clock."""
    return datetime.now(timezone.utc)
