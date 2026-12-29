from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_session_context, get_db, require_csrf
from app.schemas.agent import (
    AgentChatRequest,
    AgentChatResponse,
    AgentConversationsResponse,
    AgentSuggestionsResponse,
    AgentSummaryResponse,
)
from app.schemas.auth import LogoutResponse
from app.services.agent_service import (
    clear_agent_conversation,
    get_agent_suggestions,
    get_agent_summary,
    list_agent_conversations,
    run_agent_chat,
)
from app.services.auth_service import SessionContext

router = APIRouter(tags=["agent"])


@router.get(
    "/transactions/{transaction_id}/agent/summary",
    response_model=AgentSummaryResponse,
    summary="Retrieve transaction-scoped evidence summary, gaps, and explainable findings",
)
def get_agent_summary_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> AgentSummaryResponse:
    return get_agent_summary(db, ctx, transaction_id)


@router.get(
    "/transactions/{transaction_id}/agent/suggestions",
    response_model=AgentSuggestionsResponse,
    summary="Retrieve contextual starter questions for the transaction's Evidence Intelligence Agent",
)
def get_agent_suggestions_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> AgentSuggestionsResponse:
    return get_agent_suggestions(db, ctx, transaction_id)


@router.get(
    "/transactions/{transaction_id}/agent/conversations",
    response_model=AgentConversationsResponse,
    summary="List persisted Evidence Intelligence conversations for a transaction",
)
def list_agent_conversations_endpoint(
    transaction_id: str,
    ctx: SessionContext = Depends(get_current_session_context),
    db: Session = Depends(get_db),
) -> AgentConversationsResponse:
    return list_agent_conversations(db, ctx, transaction_id)


@router.post(
    "/transactions/{transaction_id}/agent/chat",
    response_model=AgentChatResponse,
    status_code=status.HTTP_200_OK,
    summary="Ask the Evidence Intelligence Agent a grounded question about this transaction",
)
def agent_chat_endpoint(
    transaction_id: str,
    payload: AgentChatRequest,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> AgentChatResponse:
    return run_agent_chat(db, ctx, transaction_id, payload)


@router.delete(
    "/transactions/{transaction_id}/agent/conversations/{conversation_id}",
    response_model=LogoutResponse,
    status_code=status.HTTP_200_OK,
    summary="Clear a persisted Evidence Intelligence conversation thread for this transaction",
)
def clear_agent_conversation_endpoint(
    transaction_id: str,
    conversation_id: str,
    ctx: SessionContext = Depends(require_csrf),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    clear_agent_conversation(db, ctx, transaction_id, conversation_id)
    return LogoutResponse(message="Conversation cleared.")
