"""The fallback engine: any model the Kestrel engine can't run, through Hugging Face transformers.

The Kestrel engine (engine.py) runs the common architectures from their weight files directly. For everything else
(new or rare architectures, vision-language models used for text, tokenizers without a tokenizer.json…) the server
loads the model with transformers instead. Same interface as engine.Engine: encode(), generate() streaming text,
a lock, tok_config for the chat template, and .model with device / dtype / max_ctx / note.

Models whose repo needs its own Python code (trust_remote_code) aren't run: that would execute code downloaded from
the internet.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path
from types import SimpleNamespace
from typing import Iterator

import torch

from .engine import SampleParams, sample, total_ram

STOP_TOKENS = ("<|im_end|>", "<|eot_id|>", "<|end_of_text|>", "</s>", "<|endoftext|>", "<end_of_turn>", "<|end|>", "<|eom_id|>")


def available() -> bool:
    try:
        import transformers  # noqa: F401
        return True
    except ImportError:
        return False


def _pick(device: str | None, path: Path):
    """(device_map, dtype, note): the GPU when there is one (spilling to system memory if the model doesn't fit), else the CPU."""
    if device and device != "auto":
        dev = torch.device(device)
        if dev.type == "cuda":
            return {"": str(dev)}, torch.bfloat16 if torch.cuda.get_device_capability(dev)[0] >= 8 else torch.float16, ""
        return {"": str(dev)}, torch.float32, ""
    if torch.cuda.is_available():
        bf16 = torch.cuda.get_device_capability(0)[0] >= 8
        name = torch.cuda.get_device_name(0)
        return "auto", torch.bfloat16 if bf16 else torch.float16, f"GPU {name} (Hugging Face transformers; parts that don't fit go to system memory)"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return {"": "mps"}, torch.float16, "Apple GPU (Hugging Face transformers)"
    size = sum(f.stat().st_size for f in path.glob("*.safetensors")) or sum(f.stat().st_size for f in path.glob("*.bin"))
    ram = total_ram()
    fp32 = not ram or size * 2 < ram * 0.8  # files are usually 16-bit: float32 doubles them
    return {"": "cpu"}, torch.float32 if fp32 else torch.bfloat16, "CPU (Hugging Face transformers)"


def _friendly(e: Exception) -> str:
    msg = str(e)
    if "trust_remote_code" in msg:
        return ("This model needs its own Python code from its Hugging Face repo, and Kestrel Server doesn't run code downloaded "
                "from the internet. Look for a version of it that works with the standard transformers library.")
    if "does not recognize this architecture" in msg or "Unrecognized configuration class" in msg:
        return "Neither the Kestrel engine nor Hugging Face transformers can run this model's architecture yet."
    return msg.splitlines()[0][:400] if msg else type(e).__name__


class HFEngine:
    def __init__(self, path: str | Path, device: str | None = None, max_ctx: int = 8192, name: str | None = None):
        from transformers import AutoConfig, AutoModelForCausalLM, AutoTokenizer
        self.path = Path(path)
        self.name = name or self.path.name
        try:
            self.tok = AutoTokenizer.from_pretrained(str(self.path))
            config = AutoConfig.from_pretrained(str(self.path))
            device_map, dtype, note = _pick(device, self.path)
            kw = {"dtype": dtype, "device_map": device_map, "low_cpu_mem_usage": True}
            try:
                model = AutoModelForCausalLM.from_pretrained(str(self.path), **kw)
            except ValueError as e:
                if "Unrecognized configuration class" not in str(e):
                    raise
                from transformers import AutoModelForImageTextToText  # vision-language models, used for text
                model = AutoModelForImageTextToText.from_pretrained(str(self.path), **kw)
        except Exception as e:  # noqa: BLE001
            raise RuntimeError(_friendly(e)) from e
        self.hf = model.eval()
        text_cfg = config.get_text_config() if hasattr(config, "get_text_config") else config
        trained = getattr(text_cfg, "max_position_embeddings", None) or max_ctx
        dev = next(self.hf.parameters()).device
        self.model = SimpleNamespace(device=dev, dtype=dtype, max_ctx=min(max_ctx, trained), note=note,
                                     cfg=SimpleNamespace(layers=getattr(text_cfg, "num_hidden_layers", 0), arch=getattr(config, "model_type", "?")),
                                     hybrid=False, engine="transformers")
        tpl = self.tok.chat_template
        tc = self.path / "tokenizer_config.json"
        raw = json.loads(tc.read_text()) if tc.exists() else {}
        self.tok_config = {**raw, "chat_template": tpl or raw.get("chat_template"), "bos_token": self.tok.bos_token or "", "eos_token": self.tok.eos_token or ""}
        stop = getattr(getattr(self.hf, "generation_config", None), "eos_token_id", None)
        self.stop_ids = set(stop if isinstance(stop, list) else [stop] if stop is not None else [])
        if self.tok.eos_token_id is not None:
            self.stop_ids.add(self.tok.eos_token_id)
        for t in STOP_TOKENS:
            i = self.tok.convert_tokens_to_ids(t)
            if isinstance(i, int) and i != self.tok.unk_token_id:
                self.stop_ids.add(i)
        self.lock = threading.Lock()
        self.cache = None
        self.cached: list[int] = []

    def encode(self, text: str) -> list[int]:
        return self.tok(text, add_special_tokens=False)["input_ids"]

    def _step(self, ids: list[int]) -> torch.Tensor:
        """Feed tokens after the cache; returns the last position's logits."""
        x = torch.tensor([ids], device=self.model.device)
        out = self.hf(input_ids=x, past_key_values=self.cache, use_cache=True)
        self.cache = out.past_key_values
        return out.logits[0, -1].float()

    @torch.inference_mode()
    def generate(self, prompt_ids: list[int], params: SampleParams, cancel: threading.Event | None = None) -> Iterator[dict]:
        with self.lock:
            m = self.model
            if len(prompt_ids) >= m.max_ctx:
                raise ValueError(f"The prompt is {len(prompt_ids)} tokens; this model is loaded with a {m.max_ctx}-token context.")
            # Reuse the cached start shared with the previous request where the model's cache can be cut back.
            common = 0
            for a, b in zip(self.cached, prompt_ids):
                if a != b:
                    break
                common += 1
            common = min(common, len(prompt_ids) - 1)
            if self.cache is not None and common < len(self.cached):
                try:
                    self.cache.crop(common)
                except Exception:  # noqa: BLE001 — caches with a recurrent state can't be cut back: start over
                    self.cache, common = None, 0
            if self.cache is None:
                common = 0
            self.cached = []
            logits, pos = None, common
            try:
                while pos < len(prompt_ids):
                    part = prompt_ids[pos:pos + 512]
                    logits = self._step(part)
                    pos += len(part)
            except Exception:
                self.cache = None
                raise
            self.cached = list(prompt_ids)
            out: list[int] = []
            emitted, finish = "", "length"
            for _ in range(max(0, min(params.max_tokens, m.max_ctx - len(prompt_ids)))):
                if cancel is not None and cancel.is_set():
                    finish = "stop"
                    break
                tok = sample(logits, params)
                if tok in self.stop_ids:
                    finish = "stop"
                    break
                out.append(tok)
                text = self.tok.decode(out, skip_special_tokens=False)
                hit = next((s for s in params.stop if s and s in text), None)
                if hit:
                    cut = text.index(hit)
                    if cut > len(emitted):
                        yield {"text": text[len(emitted):cut]}
                    finish = "stop"
                    break
                if not text.endswith("�") and len(text) > len(emitted):
                    yield {"text": text[len(emitted):]}
                    emitted = text
                logits = self._step([tok])
                self.cached.append(tok)
            yield {"done": True, "finish": finish, "prompt_tokens": len(prompt_ids), "completion_tokens": len(out)}
