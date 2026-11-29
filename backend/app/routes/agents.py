"""Agents for the order desk: co-pilot, reorder reminders, collections. Read-only; staff only."""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from .. import agents
from ..deps import CHAT_LIMIT, OPERATOR, bad_request, store

router = APIRouter(prefix="/api/agents", dependencies=OPERATOR)


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=300)


@router.post("/copilot", dependencies=[CHAT_LIMIT])
def copilot(body: AskIn):
    """Ask in plain words; the agent picks read-only tools and answers from their results."""
    return bad_request(agents.copilot, store(), body.question)


@router.get("/reorder")
def reorder():
    """Shops past their usual reorder day, with a drafted WhatsApp reminder in their language."""
    return agents.reorder_due(store())


@router.get("/collections")
def collections():
    """Shops with dues, most urgent first (overdue, then credit used, then amount), with a category and a drafted reminder."""
    return sorted(agents.collections_due(store()), key=agents.priority)


@router.get("/next-actions")
def next_actions():
    """The 3-5 things most worth doing now across both agents, ranked by money at stake; collecting beats a reorder push."""
    return {"items": agents.next_actions(store()), "rule": agents.RULES["next_actions"]}


@router.get("/board")
def board():
    """Everything the Agents screen shows in one request: reorder list, collections list, next best actions and the rules."""
    return agents.board(store())
