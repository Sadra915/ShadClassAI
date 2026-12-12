import os
from typing import Any
import httpx
from fastapi import FastAPI, HTTPException, Header
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from maxrubika import Shad

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SUPABASE_ANON_KEY = os.environ["SUPABASE_ANON_KEY"]
ALLOWED_ORIGINS = [x.strip() for x in os.getenv("ALLOWED_ORIGINS", "https://shadclass-panel.onrender.com").split(",") if x.strip()]

app = FastAPI(title="ShadClass Shad Adapter", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["Authorization", "Content-Type"])

class ShadCredentials(BaseModel):
    string_session: str = Field(min_length=12, max_length=20000)
    password: str = Field(min_length=1, max_length=500)

class VoteRequest(ShadCredentials):
    poll_id: str = Field(min_length=1, max_length=300)
    selection_index: int = Field(ge=0, le=50)
    confirmed: bool = False

class GroupRequest(ShadCredentials):
    group_id: str = Field(min_length=1, max_length=300)

async def require_user(authorization: str | None):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "ورود پنل معتبر نیست.")
    token = authorization.split(" ", 1)[1].strip()
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.get(SUPABASE_URL + "/auth/v1/user", headers={"apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + token})
        if response.status_code != 200:
            raise HTTPException(401, "نشست پنل منقضی یا نامعتبر است.")
        return response.json()
    except httpx.HTTPError:
        raise HTTPException(503, "اعتبارسنجی حساب پنل موقتاً در دسترس نیست.")

def plain(value: Any):
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): plain(v) for k, v in value.items() if not str(k).startswith("_")}
    if isinstance(value, (list, tuple, set)):
        return [plain(v) for v in value]
    for method in ("model_dump", "dict"):
        fn = getattr(value, method, None)
        if callable(fn):
            try: return plain(fn())
            except Exception: pass
    if hasattr(value, "__dict__"):
        return plain(value.__dict__)
    return str(value)

def with_shad(data: ShadCredentials, fn):
    client = Shad(string_session=data.string_session, password=data.password, platform="web")
    try:
        return fn(client)
    finally:
        try: client.disconnect()
        except Exception:
            try: client.close()
            except Exception: pass

@app.get("/health")
async def health():
    return {"ok": True, "service": "shad-adapter", "library": "MAXRubika"}

@app.post("/api/shad/chats")
async def chats(data: ShadCredentials, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    try:
        result = await run_in_threadpool(with_shad, data, lambda c: c.get_chats(show_chat_guids=True))
        raw = plain(result)
        items = raw if isinstance(raw, list) else raw.get("chats", raw.get("data", [])) if isinstance(raw, dict) else []
        normalized=[]
        for item in items if isinstance(items, list) else []:
            obj=plain(item)
            if not isinstance(obj, dict): continue
            guid=str(obj.get("chat_guid") or obj.get("guid") or obj.get("object_guid") or "")
            if guid.startswith("g0"):
                normalized.append({"id":guid,"title":obj.get("title") or obj.get("name") or guid,"type":"group"})
        return {"chats": normalized, "count":len(normalized), "raw_count":len(items) if isinstance(items,list) else None}
    except Exception as exc:
        raise HTTPException(502, "گرفتن گروه‌ها از شاد ناموفق بود: " + str(exc)[:350])

@app.post("/api/shad/messages")
async def messages(data: GroupRequest, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if not data.group_id.startswith("g0"):
        raise HTTPException(400, "شناسه باید مربوط به گروه شاد باشد.")
    try:
        result = await run_in_threadpool(with_shad, data, lambda c: c.get_messages(data.group_id, types="poll"))
        return {"messages": plain(result)}
    except Exception as exc:
        raise HTTPException(502, "دریافت پیام‌های گروه ناموفق بود: " + str(exc)[:350])

@app.post("/api/shad/poll-status")
async def poll_status(data: ShadCredentials, poll_id: str, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if not poll_id or len(poll_id)>300: raise HTTPException(400, "شناسه نظرسنجی نامعتبر است.")
    try:
        result = await run_in_threadpool(with_shad, data, lambda c: c.get_poll_status(poll_id))
        return {"poll": plain(result)}
    except Exception as exc:
        raise HTTPException(502, "دریافت وضعیت نظرسنجی ناموفق بود: " + str(exc)[:350])

@app.post("/api/shad/vote")
async def vote(data: VoteRequest, authorization: str | None = Header(default=None)):
    await require_user(authorization)
    if not data.confirmed:
        raise HTTPException(400, "برای ثبت رأی باید تأیید صریح انجام شود.")
    try:
        result = await run_in_threadpool(with_shad, data, lambda c: c.vote_poll(data.poll_id, selection_index=data.selection_index))
        return {"result": plain(result), "submitted": True}
    except Exception as exc:
        raise HTTPException(502, "ثبت رأی توسط شاد ناموفق بود: " + str(exc)[:350])
