import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from utils.database import Database
from utils.async_http import HTTPResponse
from utils.ai_provider import (
    AI_PROVIDERS,
    detect_provider_from_url,
    normalize_base_url,
    resolve_ai_settings,
    send_chat_completion,
    fetch_available_models,
)
from modules.comment_generator import CommentGenerator


class AIProviderConfigTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = str(Path(self._tmp.name) / "ai_test.db")
        self.db = Database(self.db_path)

    def tearDown(self):
        self._tmp.cleanup()

    def test_url_normalization_and_provider_detection(self):
        self.assertEqual(
            normalize_base_url("https://api.openai.com/v1/chat/completions"),
            "https://api.openai.com/v1",
        )
        self.assertEqual(
            normalize_base_url("https://api.openai.com"),
            "https://api.openai.com/v1",
        )
        self.assertEqual(
            normalize_base_url("https://generativelanguage.googleapis.com/v1beta"),
            "https://generativelanguage.googleapis.com/v1beta/openai",
        )
        self.assertEqual(detect_provider_from_url("https://api.openai.com/v1"), "openai")
        self.assertEqual(detect_provider_from_url("https://openrouter.ai/api/v1"), "openrouter")
        self.assertEqual(detect_provider_from_url("https://my-llm.example.com/v1"), "custom")

    def test_comment_generator_reads_dynamic_provider_and_base_url_from_db(self):
        self.db.set_setting("ai_provider", "openai")
        self.db.set_setting("gemini_base_url", "https://api.openai.com/v1")
        self.db.set_setting("gemini_api_key", "sk-test-openai-key")
        self.db.set_setting("gemini_model", "gpt-4.1-mini")

        gen = CommentGenerator(db=self.db)
        self.assertEqual(gen._get_endpoint(), "https://api.openai.com/v1/chat/completions")
        self.assertEqual(gen._get_model(), "gpt-4.1-mini")
        self.assertEqual(gen._get_headers()["Authorization"], "Bearer sk-test-openai-key")

    def test_local_ollama_allows_empty_api_key(self):
        cfg = resolve_ai_settings(
            self.db,
            provider_override="ollama",
            base_url_override="http://127.0.0.1:11434/v1",
            api_key_override="",
            model_override="llama3.2",
        )
        self.assertFalse(cfg["requires_key"])
        self.assertEqual(cfg["chat_endpoint"], "http://127.0.0.1:11434/v1/chat/completions")
        self.assertEqual(cfg["headers"]["Authorization"], "Bearer ollama")

    async def test_send_chat_completion_retries_with_max_completion_tokens(self):
        calls = []

        class DummyClient:
            async def post(self, url, json_data=None, headers=None):
                calls.append(dict(json_data))
                if "max_tokens" in json_data:
                    return HTTPResponse(
                        status=400,
                        data={"error": {"message": "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."}},
                        headers={},
                        success=False,
                    )
                return HTTPResponse(
                    status=200,
                    data={"choices": [{"message": {"content": "Супер пост!"}}]},
                    headers={},
                    success=True,
                )

        resp, text, err = await send_chat_completion(
            DummyClient(),
            endpoint="https://custom-proxy.example.com/v1/chat/completions",
            headers={"Content-Type": "application/json"},
            model="custom-reasoning",
            messages=[{"role": "user", "content": "Привет"}],
            max_tokens=64,
            temperature=0.7,
        )
        self.assertTrue(resp.success)
        self.assertEqual(text, "Супер пост!")
        self.assertEqual(err, "")
        self.assertEqual(len(calls), 2)
        self.assertIn("max_completion_tokens", calls[1])

    async def test_fetch_available_models_filters_openai_non_chat(self):
        class FakeClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                pass

            async def get(self, url, headers=None):
                return HTTPResponse(
                    status=200,
                    data={
                        "data": [
                            {"id": "whisper-1"},
                            {"id": "text-embedding-3-small"},
                            {"id": "gpt-4.1-mini"},
                            {"id": "gpt-4o"},
                            {"id": "my-finetuned-gpt"},
                        ]
                    },
                    headers={},
                    success=True,
                )

        with patch("utils.ai_provider.AsyncHTTPClient", FakeClient):
            res = await fetch_available_models(
                base_url="https://api.openai.com/v1",
                api_key="sk-test",
                provider_id="openai",
            )
        self.assertEqual(res["status"], "ok")
        self.assertEqual(res["models"], ["gpt-4.1-mini", "gpt-4o", "my-finetuned-gpt"])

    def test_static_ui_has_all_ai_controls(self):
        root = Path(__file__).resolve().parent.parent
        html = (root / "static" / "index.html").read_text(encoding="utf-8")
        js = (root / "static" / "app.js").read_text(encoding="utf-8")
        for elem_id in (
            "set-ai-provider",
            "set-gemini-base-url",
            "set-gemini-api-key",
            "set-gemini-model",
            "btn-load-ai-models",
            "btn-test-ai-card",
            "btn-run-ai-test",
            "settings-test-result",
        ):
            self.assertIn(f'id="{elem_id}"', html)
        self.assertIn("/settings/ai-models", js)
        self.assertIn("/settings/test-ai", js)
        self.assertGreaterEqual(len(AI_PROVIDERS), 10)

    def test_worker_keyword_filter_blocks_anime_and_respects_word_boundaries(self):
        from backend.worker import BotWorker

        kws = ["нейросети", "ИИ", "AI", "аи", "вайбкодинг", "ChatGPT"]
        # Настоящие ИИ-каналы должны проходить
        self.assertTrue(BotWorker._matches_target_keywords("AI News | TestingCatalog", "testingcatalog", kws))
        self.assertTrue(BotWorker._matches_target_keywords("Новости ИИ и технологии", "novosti_ii", kws))
        self.assertTrue(BotWorker._matches_target_keywords("Вайбкодинг каждый день", "vibecoding", kws))
        # Аниме и посторонние слова с подстроками 'ai'/'аи'/'ии' НЕ должны проходить
        self.assertFalse(BotWorker._matches_target_keywords("АНИМЕ ТАРАКАНЫ - Аниме новости", "animetarakans", kws))
        self.assertFalse(BotWorker._matches_target_keywords("Anime WebM", "animewebmtg", kws))
        self.assertFalse(BotWorker._matches_target_keywords("Hentai & Isekai Senpai", "hentai_club", kws))
        self.assertFalse(BotWorker._matches_target_keywords("Хентаи и истории студии", "studio_stories", kws))

    async def test_work_modes_delays_quick_mode_and_wake_on_mode_upgrade(self):
        import time
        from backend.worker import BotWorker

        acc_id = self.db.add_account("+15550001111", "session_mode_test", 12345, "hash")
        worker = object.__new__(BotWorker)
        worker.account_id = acc_id
        worker.db = self.db
        worker.is_running = True
        worker._settings_cache = {}
        worker._settings_cache_ttl = 5.0
        worker.logs = []
        worker.log = lambda msg, level="info": worker.logs.append((level, msg))

        # 1. Профили и реальные диапазоны задержек
        chill_delay = worker._compute_mode_comment_delay("chill")
        neutral_delay = worker._compute_mode_comment_delay("neutral")
        powerful_delay = worker._compute_mode_comment_delay("powerful")

        self.assertGreaterEqual(chill_delay, 45.0)
        self.assertLessEqual(chill_delay, 90.0)
        self.assertGreaterEqual(neutral_delay, 15.0)
        self.assertLessEqual(neutral_delay, 35.0)
        self.assertGreaterEqual(powerful_delay, 2.0)
        self.assertLessEqual(powerful_delay, 10.0)

        # 2. В chill Quick Mode отключён и лимит 2 комментария за цикл
        chill_prof = worker._get_mode_profile("chill")
        self.assertFalse(chill_prof["allow_quick_mode"])
        self.assertEqual(chill_prof["max_comments_per_cycle"], 2)
        self.assertAlmostEqual(chill_prof["prob"], 0.30)

        # 3. Быстрое пробуждение из длинного сна chill при переключении в powerful
        self.db.set_account_mode_override(acc_id, "chill")
        self.db.set_account_mode_override(acc_id, "powerful")
        t0 = time.monotonic()
        await worker._sleep_with_mode_watch(60.0, "chill")
        elapsed = time.monotonic() - t0
        self.assertLess(elapsed, 3.0)


