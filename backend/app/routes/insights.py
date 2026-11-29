"""Insights drill-downs: read-only lists behind each figure, plus forgetting a saved shop word (managers)."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import insights
from ..config import settings
from ..deps import MANAGER, OPERATOR, bad_request, store

router = APIRouter(prefix="/api/insights", dependencies=OPERATOR)


class WordIn(BaseModel):
    retailer_id: str = Field(max_length=40)
    phrase: str = Field(max_length=200)


@router.get("")
def summary():
    return insights.summary(store(), settings)


@router.get("/orders")
def orders():
    return insights.order_breakdown(store())


@router.get("/lines")
def lines():
    return insights.line_rows(store())


@router.get("/review")
def review():
    return insights.review_queue(store())


@router.get("/credit")
def credit():
    return insights.credit_orders(store())


@router.get("/words")
def words():
    return insights.words(store())


@router.get("/words/{retailer_id}/{phrase}")
def word(retailer_id: str, phrase: str):
    w = insights.word(store(), f"{retailer_id}|{phrase}")
    if not w:
        raise HTTPException(404, "This word is not saved.")
    return w


@router.post("/words/remove")
def remove_word(body: WordIn, user: dict = MANAGER):
    removed = bad_request(insights.remove_word, store(), body.retailer_id, body.phrase, status=404)
    return {"removed": removed, "by": f"{user['name']} ({user['role']})"}


@router.get("/callbacks")
def callbacks():
    return insights.callbacks(store())


@router.get("/time")
def time_saved():
    return insights.time_saved(store(), settings)


@router.get("/cost")
def cost():
    return insights.cost(store(), settings)
