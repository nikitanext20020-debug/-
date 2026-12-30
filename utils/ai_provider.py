"""
Единый модуль конфигурации и вызова OpenAI-совместимых AI-сервисов.
Поддерживает OpenAI, OpenRouter, RouterAI, ProxyAPI, Google Gemini (OpenAI compat),
DeepSeek, Groq, xAI (Grok), Mistral, Together, VseGPT/Polza, Ollama/LM Studio и любые кастомные URL.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

from config import Config
from utils.async_http import AsyncHTTPClient, HTTPResponse


AI_PROVIDERS: List[Dict[str, Any]] = [
    {
        "id": "openai",
        "name": "OpenAI (официальный API)",
        "base_url": "https://api.openai.com/v1",
        "requires_key": True,
        "key_placeholder": "sk-proj-...",
        "default_model": "gpt-4.1-mini",
        "models": [
            "gpt-4.1-mini",
            "gpt-4.1",
            "gpt-4.1-nano",
            "gpt-4o-mini",
            "gpt-4o",
            "gpt-5-mini",
            "gpt-5",
            "o4-mini",
        ],
        "hint": "Прямой API OpenAI (platform.openai.com). С сервера/ПК в РФ может требовать прокси/VPN.",
    },
    {
        "id": "openrouter",
        "name": "OpenRouter (все нейросети)",
        "base_url": "https://openrouter.ai/api/v1",
        "requires_key": True,
        "key_placeholder": "sk-or-v1-...",
        "default_model": "google/gemini-2.5-flash",
        "models": [
            "google/gemini-2.5-flash",
            "google/gemini-2.5-flash-lite",
            "openai/gpt-4.1-mini",
            "openai/gpt-4o-mini",
            "anthropic/claude-3.5-haiku",
            "deepseek/deepseek-chat-v3-0324",
            "x-ai/grok-3-mini-beta",
        ],
        "hint": "Единый ключ ко всем моделям (OpenAI, Claude, Gemini, DeepSeek, Grok) на openrouter.ai.",
    },
    {
        "id": "routerai",
        "name": "RouterAI (РФ агрегатор)",
        "base_url": "https://routerai.ru/api/v1",
        "requires_key": True,
        "key_placeholder": "sk-...",
        "default_model": "google/gemini-3-flash-preview",
        "models": [
            "google/gemini-3-flash-preview",
            "google/gemini-2.5-flash",
            "google/gemini-2.5-flash-lite",
            "openai/gpt-4.1-mini",
            "openai/gpt-4o-mini",
            "deepseek/deepseek-chat",
        ],
        "hint": "Работает из РФ без VPN, оплата в рублях (routerai.ru).",
    },
    {
        "id": "proxyapi",
        "name": "ProxyAPI.ru (OpenAI в РФ)",
        "base_url": "https://openai.api.proxyapi.ru/v1",
        "requires_key": True,
        "key_placeholder": "sk-...",
        "default_model": "gpt-4.1-mini",
        "models": [
            "gpt-4.1-mini",
            "gpt-4.1",
            "gpt-4o-mini",
            "gpt-4o",
            "o4-mini",
        ],
        "hint": "Доступ к OpenAI из РФ без VPN. Для универсального шлюза можно указать https://api.proxyapi.ru/openai/v1.",
    },
    {
        "id": "gemini",
        "name": "Google Gemini (AI Studio)",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "requires_key": True,
        "key_placeholder": "AIzaSy...",
        "default_model": "gemini-2.5-flash",
        "models": [
            "gemini-2.5-flash",
            "gemini-2.5-flash-lite",
            "gemini-2.5-pro",
            "gemini-2.0-flash",
        ],
        "hint": "Официальный ключ из Google AI Studio (aistudio.google.com) через OpenAI-совместимый шлюз.",
    },
    {
        "id": "deepseek",
        "name": "DeepSeek (официальный API)",
        "base_url": "https://api.deepseek.com/v1",
        "requires_key": True,
        "key_placeholder": "sk-...",
        "default_model": "deepseek-chat",
        "models": [
            "deepseek-chat",
            "deepseek-reasoner",
        ],
        "hint": "Официальный API platform.deepseek.com (очень дешёвый текстовый инференс, без Vision).",
    },
    {
        "id": "groq",
        "name": "Groq (сверхбыстрый API)",
        "base_url": "https://api.groq.com/openai/v1",
        "requires_key": True,
        "key_placeholder": "gsk_...",
        "default_model": "llama-3.3-70b-versatile",
        "models": [
            "llama-3.3-70b-versatile",
            "llama-3.1-8b-instant",
            "meta-llama/llama-4-scout-17b-16e-instruct",
        ],
        "hint": "Мгновенная генерация на console.groq.com.",
    },
    {
        "id": "xai",
        "name": "xAI (Grok)",
        "base_url": "https://api.x.ai/v1",
        "requires_key": True,
        "key_placeholder": "xai-...",
        "default_model": "grok-3-mini",
        "models": [
            "grok-3-mini",
            "grok-3",
            "grok-2-latest",
        ],
        "hint": "Официальный API xAI (console.x.ai).",
    },
    {
        "id": "mistral",
        "name": "Mistral AI",
        "base_url": "https://api.mistral.ai/v1",
        "requires_key": True,
        "key_placeholder": "...",
        "default_model": "mistral-small-latest",
        "models": [
            "mistral-small-latest",
            "mistral-medium-latest",
            "pixtral-large-latest",
        ],
        "hint": "Официальный API console.mistral.ai.",
    },
    {
        "id": "together",
        "name": "Together AI",
        "base_url": "https://api.together.xyz/v1",
        "requires_key": True,
        "key_placeholder": "...",
        "default_model": "meta-llama/Llama-3.3-70B-Instruct-Turbo",
        "models": [
            "meta-llama/Llama-3.3-70B-Instruct-Turbo",
            "Qwen/Qwen2.5-72B-Instruct-Turbo",
            "deepseek-ai/DeepSeek-V3",
        ],
        "hint": "Облако открытых моделей api.together.ai.",
    },
    {
        "id": "vsegpt",
        "name": "VseGPT / Polza / РФ-шлюзы",
        "base_url": "https://api.vsegpt.ru/v1",
        "requires_key": True,
        "key_placeholder": "sk-or-vv-...",
        "default_model": "openai/gpt-4o-mini",
        "models": [
            "openai/gpt-4o-mini",
            "google/gemini-2.5-flash",
            "deepseek/deepseek-chat",
        ],
        "hint": "Российский шлюз VseGPT (или укажите URL Polza / Bothub / AITunnel в поле Base URL).",
    },
    {
        "id": "ollama",
        "name": "Ollama / LM Studio (локально)",
        "base_url": "http://127.0.0.1:11434/v1",
        "requires_key": False,
        "key_placeholder": "не требуется (можно оставить пустым)",
        "default_model": "llama3.2",
        "models": [
            "llama3.2",
            "qwen2.5:7b",
            "gemma3:12b",
            "mistral",
        ],
        "hint": "Локальная нейросеть без оплаты: Ollama (:11434/v1) или LM Studio (:1234/v1).",
    },
    {
        "id": "custom",
        "name": "Свой сервис (Custom OpenAI-compatible URL)",
        "base_url": "",
        "requires_key": False,
        "key_placeholder": "sk-... (если требуется сервисом)",
        "default_model": "",
        "models": [],
        "hint": "Любой совместимый с OpenAI /v1/chat/completions сервер или корпоративный прокси.",
    },
]

PROVIDER_MAP: Dict[str, Dict[str, Any]] = {p["id"]: p for p in AI_PROVIDERS}


def detect_provider_from_url(base_url: str) -> str:
    """Определяет ID провайдера по Base URL."""
    raw = (base_url or "").strip().lower()
    if not raw:
        return "routerai"
    if "api.openai.com" in raw:
        return "openai"
    if "openrouter.ai" in raw:
        return "openrouter"
    if "routerai.ru" in raw:
        return "routerai"
    if "proxyapi.ru" in raw:
        return "proxyapi"
    if "generativelanguage.googleapis.com" in raw:
        return "gemini"
    if "api.deepseek.com" in raw:
        return "deepseek"
    if "api.groq.com" in raw:
        return "groq"
    if "api.x.ai" in raw:
        return "xai"
    if "api.mistral.ai" in raw:
        return "mistral"
    if "api.together.xyz" in raw or "together.ai" in raw:
        return "together"
    if "vsegpt.ru" in raw:
        return "vsegpt"
    if "11434" in raw or "1234" in raw or "localhost" in raw or "127.0.0.1" in raw:
        return "ollama"
    return "custom"


def normalize_base_url(base_url: Optional[str], provider_id: Optional[str] = None) -> str:
    """Приводит введённый пользователем URL к чистому базовому префиксу OpenAI API (без /chat/completions)."""
    url = (base_url or "").strip()
    if not url and provider_id and provider_id in PROVIDER_MAP:
        url = PROVIDER_MAP[provider_id]["base_url"]
    if not url:
        url = Config.GEMINI_BASE_URL

    url = url.rstrip("/")

    # Если вставили полный endpoint — отрезаем хвост
    for suffix in ("/chat/completions", "/completions", "/models"):
        if url.lower().endswith(suffix):
            url = url[: -len(suffix)].rstrip("/")

    # Если забыли схему
    if url and not url.lower().startswith(("http://", "https://")):
        is_local = url.startswith(("localhost", "127.0.0.1", "0.0.0.0", "192.168.", "10."))
        url = ("http://" if is_local else "https://") + url

    parsed = urlparse(url)
    host = (parsed.netloc or "").lower()
    path = (parsed.path or "").rstrip("/")

    # Умное дополнение пути для популярных сервисов, если вставили голый домен
    if host == "generativelanguage.googleapis.com" and path in ("", "/v1", "/v1beta"):
        return f"{parsed.scheme}://{parsed.netloc}/v1beta/openai"
    if host in ("api.openai.com", "api.deepseek.com", "api.x.ai", "api.mistral.ai", "api.together.xyz", "api.vsegpt.ru", "openai.api.proxyapi.ru") and path == "":
        return f"{parsed.scheme}://{parsed.netloc}/v1"
    if host in ("openrouter.ai", "routerai.ru") and path in ("", "/api"):
        return f"{parsed.scheme}://{parsed.netloc}/api/v1"
    if host == "api.groq.com" and path in ("", "/openai"):
        return f"{parsed.scheme}://{parsed.netloc}/openai/v1"
    if host == "api.proxyapi.ru" and path == "":
        return f"{parsed.scheme}://{parsed.netloc}/openai/v1"

    return url


def is_local_url(base_url: str) -> bool:
    low = (base_url or "").lower()
    return any(h in low for h in ("127.0.0.1", "localhost", "0.0.0.0", "192.168.", "10."))


def is_reasoning_model(model: str) -> bool:
    """Определяет модели со скрытыми токенами рассуждения (reasoning), которым нельзя ставить крошечный max_tokens."""
    m = (model or "").strip().lower()
    short = m.split("/")[-1]
    if short.startswith(("o1", "o3", "o4", "gpt-5")):
        return True
    return any(
        tag in m
        for tag in (
            "reasoner",
            "deepseek-r1",
            "gemini-3",
            "gemini-2.5-pro",
            "qwq",
            "thinking",
        )
    )


def resolve_ai_settings(
    db=None,
    *,
    api_key_override: Optional[str] = None,
    model_override: Optional[str] = None,
    base_url_override: Optional[str] = None,
    provider_override: Optional[str] = None,
) -> Dict[str, Any]:
    """Возвращает полную актуальную конфигурацию AI (ключ, модель, URL, заголовки, провайдер)."""
    stored_provider = ""
    stored_base_url = ""
    stored_key = ""
    stored_model = ""

    if db is not None:
        stored_provider = (db.get_setting("ai_provider", "") or "").strip()
        stored_base_url = (db.get_setting("gemini_base_url", "") or "").strip()
        stored_key = (db.get_setting("gemini_api_key", Config.GEMINI_API_KEY) or "").strip()
        stored_model = (db.get_setting("gemini_model", Config.GEMINI_MODEL) or "").strip()

    provider_id = (provider_override if provider_override is not None else stored_provider).strip().lower()

    raw_base_url = (
        base_url_override
        if base_url_override is not None
        else (stored_base_url or (PROVIDER_MAP.get(provider_id, {}).get("base_url") or Config.GEMINI_BASE_URL))
    )
    base_url = normalize_base_url(raw_base_url, provider_id or None)

    if not provider_id or provider_id not in PROVIDER_MAP:
        provider_id = detect_provider_from_url(base_url)

    preset = PROVIDER_MAP.get(provider_id, PROVIDER_MAP["custom"])

    api_key = (
        api_key_override
        if api_key_override is not None
        else (stored_key or Config.GEMINI_API_KEY or "")
    ).strip()

    model = (
        model_override
        if model_override is not None
        else (stored_model or preset.get("default_model") or Config.GEMINI_MODEL or "")
    ).strip()

    requires_key = bool(preset.get("requires_key", True)) and not is_local_url(base_url)

    headers: Dict[str, str] = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    elif is_local_url(base_url):
        headers["Authorization"] = "Bearer ollama"

    if "openrouter.ai" in base_url.lower():
        headers["HTTP-Referer"] = "http://localhost:8000"
        headers["X-Title"] = "NEURO.CORE"

    return {
        "provider_id": provider_id,
        "provider_name": preset["name"],
        "base_url": base_url,
        "chat_endpoint": f"{base_url}/chat/completions",
        "models_endpoint": f"{base_url}/models",
        "api_key": api_key,
        "model": model,
        "requires_key": requires_key,
        "headers": headers,
    }


def extract_api_error(data: Any, status: Optional[int] = None) -> str:
    """Извлекает понятный текст ошибки из JSON/строки ответа любого AI провайдера."""
    try:
        if isinstance(data, dict):
            err = data.get("error")
            if isinstance(err, dict):
                msg = err.get("message") or err.get("detail") or err.get("code") or str(err)
                return str(msg)[:300]
            if isinstance(err, list) and err:
                first = err[0]
                if isinstance(first, dict):
                    msg = first.get("message") or first.get("error", {}).get("message") or str(first)
                    return str(msg)[:300]
            if isinstance(err, str) and err.strip():
                return err.strip()[:300]
            if "detail" in data and data["detail"]:
                return str(data["detail"])[:300]
            if "message" in data and data["message"]:
                return str(data["message"])[:300]
            return str(data)[:300]
        if isinstance(data, str) and data.strip():
            return data.strip()[:300]
    except Exception:
        pass
    return f"HTTP {status}" if status else "пустой ответ от API (проверьте URL, ключ и модель)"


def extract_choice_text(data: Any) -> str:
    """Безопасно извлекает текст ответа из OpenAI-совместимого ответа (включая список блоков content)."""
    if not isinstance(data, dict):
        return ""
    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        return ""
    first = choices[0] if isinstance(choices[0], dict) else {}
    msg = first.get("message") if isinstance(first.get("message"), dict) else {}
    content = msg.get("content")
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") in ("text", "output_text", None):
                txt = item.get("text") or item.get("content") or ""
                if isinstance(txt, str):
                    parts.append(txt)
            elif isinstance(item, str):
                parts.append(item)
        return "\n".join(parts).strip()
    if isinstance(first.get("text"), str):
        return first["text"].strip()
    return ""


async def send_chat_completion(
    http_client: AsyncHTTPClient,
    *,
    endpoint: str,
    headers: Dict[str, str],
    model: str,
    messages: List[Dict[str, Any]],
    max_tokens: int = 256,
    temperature: Optional[float] = None,
) -> Tuple[HTTPResponse, str, str]:
    """
    Отправляет запрос к /chat/completions с авто-адаптацией под модели OpenAI o1/o3/o4/gpt-5
    (автоматический переход на max_completion_tokens и отключение неподдерживаемого temperature).
    """
    effective_tokens = max(max_tokens, 320) if is_reasoning_model(model) else max_tokens
    short_model = (model or "").strip().lower().split("/")[-1]
    use_max_completion = "api.openai.com" in endpoint.lower() and short_model.startswith(("o1", "o3", "o4", "gpt-5"))

    payload: Dict[str, Any] = {
        "model": model,
        "messages": messages,
    }
    if use_max_completion:
        payload["max_completion_tokens"] = effective_tokens
    else:
        payload["max_tokens"] = effective_tokens
        if temperature is not None:
            payload["temperature"] = temperature

    response = await http_client.post(endpoint, json_data=payload, headers=headers)

    # Авто-повтор, если сторонний прокси/OpenAI требует max_completion_tokens или отвергает temperature
    if not response.success and response.status == 400:
        err_low = extract_api_error(response.data, response.status).lower()
        retry_needed = False
        if "max_completion_tokens" in err_low and "max_tokens" in payload:
            payload["max_completion_tokens"] = payload.pop("max_tokens")
            retry_needed = True
        if "temperature" in err_low and "temperature" in payload:
            payload.pop("temperature", None)
            retry_needed = True
        if retry_needed:
            response = await http_client.post(endpoint, json_data=payload, headers=headers)

    if response.success:
        text = extract_choice_text(response.data)
        return response, text, ""
    return response, "", extract_api_error(response.data, response.status)


_NON_CHAT_OPENAI_PREFIXES = (
    "whisper",
    "tts-",
    "dall-e",
    "text-embedding",
    "omni-moderation",
    "text-moderation",
    "babbage",
    "davinci",
    "gpt-image",
    "sora",
    "codex-mini",
)
_NON_CHAT_SUBSTRINGS = (
    "-embedding",
    "-moderation",
    "-realtime",
    "-transcribe",
    "-tts",
    "audio-preview",
)


async def fetch_available_models(
    *,
    base_url: str,
    api_key: str = "",
    provider_id: str = "",
) -> Dict[str, Any]:
    """Загружает список доступных моделей с {base_url}/models выбранного провайдера."""
    cfg = resolve_ai_settings(
        None,
        api_key_override=api_key,
        base_url_override=base_url,
        provider_override=provider_id,
    )
    if cfg["requires_key"] and not cfg["api_key"]:
        return {
            "status": "error",
            "message": "Укажите API ключ, чтобы загрузить список моделей с сервера",
            "models": PROVIDER_MAP.get(cfg["provider_id"], {}).get("models", []),
        }

    models_url = cfg["models_endpoint"]
    is_openai_direct = "api.openai.com" in cfg["base_url"].lower()
    is_gemini_compat = "generativelanguage.googleapis.com" in cfg["base_url"].lower()

    try:
        async with AsyncHTTPClient(max_retries=0, timeout=15.0) as client:
            resp = await client.get(models_url, headers=cfg["headers"])
        if not resp.success:
            err = extract_api_error(resp.data, resp.status)
            return {
                "status": "error",
                "message": f"Сервер вернул ошибку ({resp.status}): {err}",
                "models": PROVIDER_MAP.get(cfg["provider_id"], {}).get("models", []),
            }

        raw_items: List[Any] = []
        if isinstance(resp.data, dict):
            if isinstance(resp.data.get("data"), list):
                raw_items = resp.data["data"]
            elif isinstance(resp.data.get("models"), list):
                raw_items = resp.data["models"]
        elif isinstance(resp.data, list):
            raw_items = resp.data

        model_ids: List[str] = []
        seen = set()
        for item in raw_items:
            mid = ""
            if isinstance(item, dict):
                mid = str(item.get("id") or item.get("name") or "").strip()
            elif isinstance(item, str):
                mid = item.strip()
            if not mid:
                continue
            if is_gemini_compat and mid.startswith("models/"):
                mid = mid[len("models/"):]
            low = mid.lower()
            if is_openai_direct and (
                low.startswith(_NON_CHAT_OPENAI_PREFIXES)
                or any(sub in low for sub in _NON_CHAT_SUBSTRINGS)
            ):
                continue
            if mid not in seen:
                seen.add(mid)
                model_ids.append(mid)

        # Помещаем рекомендованные модели провайдера в начало списка, если они есть
        preset_models = PROVIDER_MAP.get(cfg["provider_id"], {}).get("models", [])
        preset_set = set(preset_models)
        prioritized = [m for m in preset_models if m in seen] + sorted(
            [m for m in model_ids if m not in preset_set]
        )

        return {
            "status": "ok",
            "models": prioritized,
            "count": len(prioritized),
            "base_url": cfg["base_url"],
            "provider": cfg["provider_name"],
            "message": f"Загружено моделей: {len(prioritized)}",
        }
    except Exception as e:
        return {
            "status": "error",
            "message": f"Не удалось получить список моделей: {e}",
            "models": PROVIDER_MAP.get(cfg["provider_id"], {}).get("models", []),
        }
