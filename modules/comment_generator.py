"""
Модуль генерации комментариев через Gemini (совместимый с OpenAI API для RouterAI)
Поддерживает как синхронный, так и асинхронный режим работы.
"""
import asyncio
import base64
import random
from typing import Optional
from config import Config
from utils.async_http import AsyncHTTPClient, get_http_client
from utils.ai_provider import (
    resolve_ai_settings,
    send_chat_completion,
    extract_api_error,
    extract_choice_text,
)


def _finalize_comment(content: str, max_words: int) -> str:
    """
    Аккуратно нормализует и (при необходимости) укорачивает комментарий.

    Раньше текст резался жёстко: `" ".join(words[:max_words])` — из-за чего
    коммент обрывался на полуслове/полупредложении ("Ого, какой крутой").
    А `.replace("'", "")` вырезал апострофы, ломая слова ("don't" → "dont").

    Теперь:
    - убираем только ОБРАМЛЯЮЩИЕ кавычки (модель часто оборачивает ответ в них),
      апострофы и внутренние кавычки сохраняем;
    - если текст длиннее лимита — режем по границе предложения, а не по слову,
      чтобы фраза выглядела законченной.
    """
    if not content:
        return ""

    text = content.strip()

    # Снимаем обрамляющие кавычки (парные), не трогая внутренние апострофы
    for q in ('"', '«', '“', '"', "'"):
        if len(text) >= 2 and text.startswith(q):
            closing = {'«': '»', '“': '”'}.get(q, q)
            if text.endswith(closing):
                text = text[1:-1].strip()
                break

    words = text.split()
    # Небольшой буфер: не режем, если чуть длиннее лимита
    if len(words) <= max_words + 5:
        return text.strip()

    # Слишком длинно — набираем предложения, пока укладываемся в лимит
    import re
    sentences = re.split(r'(?<=[.!?…])\s+', text)
    result = ""
    count = 0
    for sent in sentences:
        sent_words = len(sent.split())
        if count and count + sent_words > max_words + 5:
            break
        result = (result + " " + sent).strip()
        count += sent_words
        if count >= max_words:
            break

    # Fallback: одно длинное предложение без знаков препинания (или первое
    # предложение само по себе длиннее лимита) — режем по словам, не оставляя
    # висящую открытую пунктуацию в конце.
    if not result or len(result.split()) > max_words + 5:
        result = " ".join(words[:max_words]).rstrip(",;:—- ")

    return result.strip()


class CommentGenerator:
    """Класс для генерации комментариев через Gemini (RouterAI / OpenAI API format)"""
    
    def __init__(self, api_key: str = None, db = None):
        self._api_key_override = api_key
        self.db = db
        self._http_client: Optional[AsyncHTTPClient] = None
        # Последняя причина, по которой комментарий не был сгенерирован.
        # Воркер читает её, чтобы показать понятную ошибку в панели логов.
        self.last_error: str = ""
    
    def _get_ai_config(self) -> dict:
        if self.db:
            cfg = resolve_ai_settings(self.db)
            if not cfg["api_key"] and self._api_key_override:
                cfg = resolve_ai_settings(self.db, api_key_override=self._api_key_override)
            return cfg
        return resolve_ai_settings(None, api_key_override=self._api_key_override)

    def _get_api_key(self) -> str:
        """Получает актуальный API ключ (из БД или конфига)"""
        return self._get_ai_config()["api_key"]
    
    def _get_model(self) -> str:
        """Получает актуальную модель (из БД или конфига)"""
        return self._get_ai_config()["model"]

    def _get_max_tokens(self) -> int:
        """
        Лимит токенов ответа. Для reasoning-моделей (gemini-3-flash-preview)
        держим большой запас, иначе модель тратит бюджет на скрытые рассуждения
        и возвращает пустой/обрезанный текст.
        """
        default = Config.COMMENT_MAX_TOKENS
        if self.db:
            try:
                val = int(self.db.get_setting("comment_max_tokens", default) or default)
                return max(val, 256)  # ниже 256 reasoning-модель почти всегда возвращает пустоту
            except (TypeError, ValueError):
                return default
        return default
    
    def _get_headers(self) -> dict:
        """Получает заголовки с актуальным API ключом"""
        return self._get_ai_config()["headers"]
    
    def _get_endpoint(self) -> str:
        """Получает endpoint API"""
        return self._get_ai_config()["chat_endpoint"]
    
    def _get_http_client(self) -> AsyncHTTPClient:
        """Получает HTTP клиент (создаёт если нужно)"""
        if self._http_client is None:
            self._http_client = AsyncHTTPClient(max_retries=3, base_delay=1.0, timeout=30.0)
        return self._http_client

    def _extract_api_error(self, data) -> str:
        """Достаёт человекочитаемое сообщение об ошибке из ответа API."""
        try:
            if isinstance(data, dict):
                err = data.get("error")
                if isinstance(err, dict):
                    return err.get("message") or err.get("code") or str(err)
                if isinstance(err, str):
                    return err
                return str(data)[:200]
            if data:
                return str(data)[:200]
        except Exception:
            pass
        return "нет тела ответа (проверьте ключ, модель и баланс)"
    
    async def generate_comment_async(
        self, 
        post_text: str = "", 
        image_bytes: Optional[bytes] = None
    ) -> str:
        """
        Асинхронно генерирует комментарий к посту.
        
        Args:
            post_text: Текст поста
            image_bytes: Байты изображения (опционально)
            
        Returns:
            Сгенерированный комментарий
        """
        self.last_error = ""
        try:
            cfg = self._get_ai_config()
            if cfg["requires_key"] and not cfg["api_key"]:
                self.last_error = "не задан AI API ключ (Настройки → Нейросеть → API ключ)"
                return ""

            messages = []
            system_prompt = Config.COMMENT_PERSONA_SYSTEM
            
            # Берём промпт из БД если есть
            if self.db:
                system_prompt = self.db.get_setting("comment_prompt", Config.COMMENT_PERSONA_SYSTEM) or Config.COMMENT_PERSONA_SYSTEM
            
            if post_text.strip():
                user_text_prompt = f"Текст поста: {post_text}\n\nНапиши комментарий."
            else:
                user_text_prompt = "Напиши комментарий к этому изображению/посту (текста нет)."

            # Обработка изображения (Vision): multipart только при наличии картинки, иначе чистая строка
            if image_bytes and Config.SUPPORT_IMAGES:
                b64_image = base64.b64encode(image_bytes).decode('utf-8')
                image_url = f"data:image/jpeg;base64,{b64_image}"
                user_content = [
                    {"type": "text", "text": user_text_prompt},
                    {"type": "image_url", "image_url": {"url": image_url}},
                ]
            else:
                user_content = user_text_prompt

            messages.append({"role": "system", "content": system_prompt})
            messages.append({"role": "user", "content": user_content})

            client = self._get_http_client()
            response, content, err_detail = await send_chat_completion(
                client,
                endpoint=cfg["chat_endpoint"],
                headers=cfg["headers"],
                model=cfg["model"],
                messages=messages,
                max_tokens=self._get_max_tokens(),
                temperature=Config.COMMENT_TEMPERATURE,
            )

            # Fallback для текстовых моделей (например DeepSeek), если пост содержит и картинку, и текст
            if not response.success and image_bytes and post_text.strip() and response.status in (400, 422):
                text_only_messages = [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_text_prompt},
                ]
                response, content, err_detail = await send_chat_completion(
                    client,
                    endpoint=cfg["chat_endpoint"],
                    headers=cfg["headers"],
                    model=cfg["model"],
                    messages=text_only_messages,
                    max_tokens=self._get_max_tokens(),
                    temperature=Config.COMMENT_TEMPERATURE,
                )
            
            if response.success:
                comment = _finalize_comment(content, Config.COMMENT_MAX_WORDS)
                
                if not comment:
                    self.last_error = "модель вернула пустой ответ (возможно, сработал фильтр контента)"
                return comment if comment else ""  # Пустая строка вместо fallback
            else:
                detail = err_detail or self._extract_api_error(response.data)
                self.last_error = f"API {response.status}: {detail}"
                print(f"Ошибка API ({response.status}): {response.data}")
                return ""  # Не отправляем шаблонные комментарии

        except Exception as e:
            self.last_error = str(e)
            print(f"Ошибка генерации комментария: {e}")
            return ""  # Лучше не комментировать чем писать шаблон
    
    def generate_comment(
        self, 
        post_text: str = "", 
        image_bytes: Optional[bytes] = None
    ) -> str:
        """
        Синхронная обёртка для генерации комментария.
        Использует существующий event loop или создаёт новый.
        
        Args:
            post_text: Текст поста
            image_bytes: Байты изображения (опционально)
            
        Returns:
            Сгенерированный комментарий
        """
        try:
            # Пробуем получить текущий event loop
            try:
                loop = asyncio.get_running_loop()
                # Мы уже в async контексте - создаём новый HTTP клиент для синхронного вызова
                # и используем requests вместо aiohttp
                return self._generate_comment_sync(post_text, image_bytes)
            except RuntimeError:
                # Нет активного event loop - можем использовать asyncio.run
                return asyncio.run(self.generate_comment_async(post_text, image_bytes))
        except Exception as e:
            print(f"Ошибка в синхронной обёртке: {e}")
            return ""  # Не отправляем шаблонные комментарии
    
    def _generate_comment_sync(self, post_text: str = "", image_bytes: Optional[bytes] = None) -> str:
        """Синхронная генерация комментария через requests"""
        self.last_error = ""
        try:
            import requests

            cfg = self._get_ai_config()
            if cfg["requires_key"] and not cfg["api_key"]:
                self.last_error = "не задан AI API ключ (Настройки → Нейросеть → API ключ)"
                return ""

            messages = []
            system_prompt = Config.COMMENT_PERSONA_SYSTEM
            
            # Берём промпт из БД если есть
            if self.db:
                system_prompt = self.db.get_setting("comment_prompt", Config.COMMENT_PERSONA_SYSTEM) or Config.COMMENT_PERSONA_SYSTEM
            
            if post_text.strip():
                user_text_prompt = f"Текст поста: {post_text}\n\nНапиши комментарий."
            else:
                user_text_prompt = "Напиши комментарий к этому изображению/посту (текста нет)."

            if image_bytes and Config.SUPPORT_IMAGES:
                b64_image = base64.b64encode(image_bytes).decode('utf-8')
                image_url = f"data:image/jpeg;base64,{b64_image}"
                user_content = [
                    {"type": "text", "text": user_text_prompt},
                    {"type": "image_url", "image_url": {"url": image_url}},
                ]
            else:
                user_content = user_text_prompt

            messages.append({"role": "system", "content": system_prompt})
            messages.append({"role": "user", "content": user_content})

            payload = {
                "model": cfg["model"],
                "messages": messages,
                "max_tokens": self._get_max_tokens(),
                "temperature": Config.COMMENT_TEMPERATURE
            }

            response = requests.post(
                cfg["chat_endpoint"],
                json=payload,
                headers=cfg["headers"],
                timeout=30
            )
            
            if response.status_code == 200:
                data = response.json()
                content = extract_choice_text(data)
                comment = _finalize_comment(content, Config.COMMENT_MAX_WORDS)
                
                if not comment:
                    self.last_error = "модель вернула пустой ответ (возможно, сработал фильтр контента)"
                return comment if comment else ""  # Пустая строка вместо fallback
            else:
                self.last_error = f"API {response.status_code}: {response.text[:200]}"
                print(f"Ошибка API ({response.status_code}): {response.text}")
                return ""  # Не отправляем шаблонные комментарии

        except Exception as e:
            self.last_error = str(e)
            print(f"Ошибка синхронной генерации: {e}")
            return ""  # Лучше не комментировать чем писать шаблон
    
    def _get_fallback_comment(self) -> str:
        """DEPRECATED: Возвращает пустую строку - шаблонные комментарии отключены"""
        return ""  # Шаблонные комментарии отключены
    
    async def close(self):
        """Закрывает HTTP клиент"""
        if self._http_client:
            await self._http_client.close()
            self._http_client = None
