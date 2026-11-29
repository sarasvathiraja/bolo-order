"""Every test gets a fresh in-memory database, rate limits and AI breaker; no real MongoDB or keys needed."""
import mongomock
import pytest

from app import main
from app.store import Store


@pytest.fixture(autouse=True)
def fresh_store():
    from app.ai import breaker
    from app.security import limiter
    limiter.reset()
    breaker.fails, breaker.open_until = 0, 0.0
    s = Store(mongomock.MongoClient().db)
    s.reset()
    main.use_store(s)
    yield s
