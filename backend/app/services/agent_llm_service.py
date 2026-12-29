from __future__ import annotations

import json
import logging
import re
import time
from typing import Any

import httpx
from pydantic import ValidationError

from app.core.config import get_settings
from app.schemas.agent import AIAgentStructuredPayload

logger = logging.getLogger(__name__)

_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"


class AgentProviderError(Exception):
    """Typed exception for unconfigured, timed-out, unavailable, or malformed agent LLM calls."""

    def __init__(self, message: str, *, code: str = "provider_error", status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def _http_post_agent(
    client: httpx.Client,
    url: str,
    *,
    headers: dict[str, str],
    body: dict[str, Any],
) -> httpx.Response:
    return client.post(url, headers=headers, json=body)


def _extract_candidate_text(response_json: dict[str, Any]) -> str:
    candidates = response_json.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise AgentProviderError(
            "AI agent returned no response candidates.",
            code="malformed_response",
            status_code=502,
        )
    parts = candidates[0].get("content", {}).get("parts")
    if not isinstance(parts, list):
        raise AgentProviderError(
            "AI agent response lacked structured content parts.",
            code="malformed_response",
            status_code=502,
        )
    text_chunks = [str(p.get("text")) for p in parts if isinstance(p, dict) and p.get("text")]
    combined = "\n".join(text_chunks).strip()
    if not combined:
        raise AgentProviderError(
            "AI agent returned an empty response.",
            code="malformed_response",
            status_code=502,
        )
    return combined


def generate_agent_response(
    *,
    system_prompt: str,
    user_prompt: str,
) -> tuple[AIAgentStructuredPayload, str]:
    """
    Call the configured Gemini model with strict JSON output mode, retries, timeouts,
    and Pydantic response validation.
    """
    settings = get_settings()
    if not settings.has_gemini_api_key:
        raise AgentProviderError(
            "Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env to ask Evidence Intelligence questions.",
            code="not_configured",
            status_code=503,
        )

    url = f"{_GEMINI_API_BASE}/{settings.gemini_model}:generateContent"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": settings.gemini_api_key.strip(),
    }
    request_body = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {
            "temperature": 0.15,
            "responseMimeType": "application/json",
        },
    }

    max_attempts = 1 + settings.extraction_max_retries
    last_error: AgentProviderError | None = None

    with httpx.Client(timeout=float(settings.ai_extraction_timeout_seconds)) as client:
        for attempt in range(1, max_attempts + 1):
            try:
                response = _http_post_agent(client, url, headers=headers, body=request_body)
            except httpx.TimeoutException as exc:
                last_error = AgentProviderError(
                    "Evidence Intelligence request timed out. Please retry.",
                    code="timeout",
                    status_code=504,
                )
                logger.warning("Agent Gemini timeout attempt %s/%s: %s", attempt, max_attempts, exc)
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue
            except httpx.RequestError as exc:
                last_error = AgentProviderError(
                    "Unable to reach the AI service right now.",
                    code="provider_unreachable",
                    status_code=502,
                )
                logger.warning(
                    "Agent Gemini network error attempt %s/%s: %s",
                    attempt,
                    max_attempts,
                    exc.__class__.__name__,
                )
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue

            if response.status_code == 429:
                last_error = AgentProviderError(
                    "AI service rate limit reached. Please retry shortly.",
                    code="rate_limited",
                    status_code=503,
                )
                if attempt < max_attempts:
                    time.sleep(min(4.0, 0.75 * attempt))
                continue

            if response.status_code in {500, 502, 503, 504}:
                last_error = AgentProviderError(
                    f"AI service temporarily unavailable (HTTP {response.status_code}).",
                    code="provider_unavailable",
                    status_code=503,
                )
                if attempt < max_attempts:
                    time.sleep(0.5 * attempt)
                continue

            if response.status_code >= 400:
                raise AgentProviderError(
                    f"AI service rejected the request (HTTP {response.status_code}).",
                    code="provider_rejected",
                    status_code=502,
                )

            try:
                raw_json = response.json()
                raw_text = _extract_candidate_text(raw_json)
                parsed = json.loads(_strip_json_fences(raw_text))
                if not isinstance(parsed, dict):
                    raise ValueError("AI agent response must be a JSON object.")
                validated = AIAgentStructuredPayload.model_validate(parsed)
                return validated, settings.gemini_model
            except (ValueError, ValidationError, json.JSONDecodeError) as exc:
                raise AgentProviderError(
                    "AI agent returned a malformed or ungrounded response payload.",
                    code="malformed_response",
                    status_code=502,
                ) from exc

    assert last_error is not None
    raise last_error
