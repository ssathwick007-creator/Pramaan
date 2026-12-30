import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import httpx

from app.core.config import BACKEND_ROOT, Settings, get_settings
from app.services.agent_llm_service import AgentProviderError, generate_agent_response


def _fake_response(status_code: int, payload: dict) -> httpx.Response:
    req = httpx.Request("POST", "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent")
    return httpx.Response(status_code=status_code, json=payload, request=req)


class GeminiConfigAndErrorClassificationTests(unittest.TestCase):
    def test_settings_loads_backend_env_regardless_of_cwd(self) -> None:
        orig_cwd = os.getcwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                os.chdir(tmp)
                s = Settings(_env_file=str(BACKEND_ROOT / ".env"))
                self.assertTrue(s.has_gemini_api_key)
                self.assertGreater(len(s.normalized_gemini_api_key), 20)
            finally:
                os.chdir(orig_cwd)

    def test_placeholder_and_bearer_normalization(self) -> None:
        self.assertFalse(Settings(gemini_api_key="your-gemini-api-key-here").has_gemini_api_key)
        self.assertFalse(Settings(gemini_api_key="   ").has_gemini_api_key)
        s = Settings(gemini_api_key=' "Bearer test-key-123" ')
        self.assertEqual(s.normalized_gemini_api_key, "test-key-123")
        self.assertTrue(s.has_gemini_api_key)

    def test_error_classification_variants(self) -> None:
        # 1. Missing key -> 503 not_configured
        with patch("app.services.agent_llm_service.get_settings", return_value=Settings(gemini_api_key="")):
            with self.assertRaises(AgentProviderError) as ctx:
                generate_agent_response(system_prompt="sys", user_prompt="usr")
            self.assertEqual(ctx.exception.code, "not_configured")
            self.assertEqual(ctx.exception.status_code, 503)

        configured = Settings(gemini_api_key="valid-format-test-key", extraction_max_retries=0)
        with patch("app.services.agent_llm_service.get_settings", return_value=configured):
            # 2. Invalid API key (HTTP 400 API_KEY_INVALID)
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(
                    400,
                    {"error": {"code": 400, "message": "API key not valid. Please pass a valid API key.", "status": "INVALID_ARGUMENT"}},
                ),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "invalid_credentials")
                self.assertEqual(ctx.exception.status_code, 502)

            # 3. Expired key (HTTP 403)
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(
                    403,
                    {"error": {"code": 403, "message": "API key expired. Please renew the API key.", "status": "PERMISSION_DENIED"}},
                ),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "invalid_credentials")
                self.assertIn("expired", ctx.exception.message.lower())

            # 4. Quota exceeded (HTTP 429 quota)
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(
                    429,
                    {"error": {"code": 429, "message": "You exceeded your current quota.", "status": "RESOURCE_EXHAUSTED"}},
                ),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "quota_exceeded")
                self.assertEqual(ctx.exception.status_code, 503)

            # 5. Transient rate limit (HTTP 429 without quota)
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(
                    429,
                    {"error": {"code": 429, "message": "Too many requests per minute.", "status": "RESOURCE_EXHAUSTED"}},
                ),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "rate_limited")
                self.assertEqual(ctx.exception.status_code, 503)

            # 6. Network timeout
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                side_effect=httpx.ReadTimeout("timed out"),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "timeout")
                self.assertEqual(ctx.exception.status_code, 504)

            # 7. Provider unavailable (HTTP 503)
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(503, {"error": {"message": "Service unavailable"}}),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "provider_unavailable")
                self.assertEqual(ctx.exception.status_code, 503)

            # 8. Malformed JSON payload
            with patch(
                "app.services.agent_llm_service._http_post_agent",
                return_value=_fake_response(200, {"candidates": [{"content": {"parts": [{"text": "not json"}]}}]}),
            ):
                with self.assertRaises(AgentProviderError) as ctx:
                    generate_agent_response(system_prompt="sys", user_prompt="usr")
                self.assertEqual(ctx.exception.code, "malformed_response")
                self.assertEqual(ctx.exception.status_code, 502)


if __name__ == "__main__":
    unittest.main()
