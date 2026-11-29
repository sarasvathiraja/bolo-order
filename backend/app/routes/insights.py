"""Insights drill-downs: read-only lists behind each figure, plus forgetting a saved shop word (managers)."""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from .. import insights
from ..config import settings
from ..deps import OPERATOR, OWNER, bad_request, store

router = APIRouter(prefix="/api/insights", dependencies=OPERATOR)
Days = Query(None, ge=1, le=366, description="Only the last N days (India time, today included). Leave out for all time.")


def st(days):
    return insights.scoped(store(), days)


class WordIn(BaseModel):
    retailer_id: str = Field(max_length=40)
    phrase: str = Field(max_length=200)


@router.get("")
def summary(days: int | None = Days):
    return insights.summary(st(days), settings)


@router.get("/orders")
def orders(days: int | None = Days):
    return insights.order_breakdown(st(days))


@router.get("/lines")
def lines(days: int | None = Days):
    return insights.line_rows(st(days))


@router.get("/review")
def review(days: int | None = Days):
    return insights.review_queue(st(days))


@router.get("/credit")
def credit(days: int | None = Days):
    return insights.credit_orders(st(days))


@router.get("/words")
def words(days: int | None = Days):
    return insights.words(st(days))


@router.get("/series")
def series(days: int = Query(7, ge=1, le=366)):
    return insights.daily(store(), days)


@router.get("/words/{retailer_id}/{phrase}")
def word(retailer_id: str, phrase: str):
    w = insights.word(store(), f"{retailer_id}|{phrase}")
    if not w:
        raise HTTPException(404, "This word is not saved.")
    return w


@router.post("/words/remove")
def remove_word(body: WordIn, user: dict = OWNER):
    removed = bad_request(insights.remove_word, store(), body.retailer_id, body.phrase, user, status=404)
    return {"removed": removed, "by": f"{user['name']} ({user['role']})"}


@router.get("/callbacks")
def callbacks(days: int | None = Days):
    return insights.callbacks(st(days))


@router.get("/time")
def time_saved(days: int | None = Days):
    return insights.time_saved(st(days), settings)


@router.get("/cost")
def cost(days: int | None = Days):
    return insights.cost(st(days), settings)
