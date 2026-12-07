import json
import os
import urllib.error
import urllib.request


INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
DEFAULT_MODEL = "gemini-3.8-flash"


def interaction_text(payload):
    output_text = payload.get("output_text")
    if isinstance(output_text, str) and output_text.strip():
        return output_text.strip()
    steps = payload.get("steps") or []
    chunks = []
    for step in steps:
        if not isinstance(step, dict) or step.get("type") != "model_output":
            continue
        for item in step.get("content") or []:
            if isinstance(item, dict) and item.get("type") == "text" and isinstance(item.get("text"), str):
                chunks.append(item["text"])
    return "\n".join(chunks).strip()


def gemini_text(prompt):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise ValueError(
            "Gemini is not configured. Add GEMINI_API_KEY to the application's .env file, then restart the app."
        )
    if len(api_key) > 512 or "\n" in api_key:
        raise ValueError("GEMINI_API_KEY is invalid.")

    model = os.environ.get("GEMINI_MODEL", DEFAULT_MODEL).strip()
    if not model or len(model) > 100 or any(character.isspace() for character in model):
        raise ValueError("GEMINI_MODEL must be a model name without whitespace.")

    body = json.dumps({
        "model": model,
        "input": prompt,
        "store": False,
    }).encode("utf-8")
    request = urllib.request.Request(
        INTERACTIONS_URL,
        data=body,
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "Api-Revision": "2026-05-20",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=50) as response:
            payload = json.loads(response.read(2_000_000))
    except urllib.error.HTTPError as error:
        try:
            body = json.loads(error.read(32_768))
            detail = body.get("error", {}).get("message", "The model provider rejected the request.")
        except (json.JSONDecodeError, AttributeError):
            detail = "The model provider rejected the request."
        if error.code == 404:
            detail = (
                f"Gemini model '{model}' is unavailable to this API key or project. "
                f"Check GEMINI_MODEL in .env and the models enabled for this key. Provider detail: {detail}"
            )
        raise RuntimeError(f"Gemini request failed ({error.code}): {str(detail)[:600]}") from None
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise RuntimeError(f"Could not reach Gemini: {str(getattr(error, 'reason', error))[:300]}") from None
    except json.JSONDecodeError as error:
        raise RuntimeError("Gemini returned an invalid JSON response.") from error

    if not isinstance(payload, dict):
        raise RuntimeError("Gemini returned an unexpected response format.")
    if payload.get("status") != "completed":
        raise RuntimeError(f"Gemini interaction did not complete (status: {payload.get('status', 'unknown')}).")
    answer = interaction_text(payload)
    if not answer:
        raise RuntimeError("Gemini returned no text. The request may have been blocked by provider safety settings.")
    return answer
