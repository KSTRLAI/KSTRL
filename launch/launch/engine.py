"""The Kestrel engine: runs Hugging Face transformer checkpoints directly from their weight files.

Written from scratch on PyTorch tensors — no transformers, no llama.cpp. One config-driven decoder covers:
  Llama 1/2/3.x (and Llama-architecture models: SmolLM, DeepSeek-R1-Distill-Llama, TinyLlama, Arcee…),
  Mistral, Qwen2/2.5 (incl. Coder, DeepSeek-R1-Distill-Qwen), Qwen3, Gemma 1/2/3 (text), Phi-3/3.5/4-mini,
  IBM Granite, OLMo 2/3, StarCoder2, SmolLM3, Seed-OSS, mixture-of-experts Mixtral / Qwen2-MoE / Qwen3-MoE, and Qwen3.5
  (text: its hybrid layers of gated linear attention (Gated DeltaNet) and gated full attention; the vision tower is skipped).
Pieces: RMSNorm / Gemma norm / LayerNorm, rotary embeddings (default, Llama 3, linear, YaRN, LongRoPE, partial),
grouped-query attention with a KV cache and sliding windows, gated and plain MLPs, top-k expert routing, sampling.
Weights load from .safetensors or PyTorch .bin files.
"""
from __future__ import annotations

import json
import math
import os
import sys
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterator

import torch
import torch.nn.functional as F
from tokenizers import Tokenizer

from .hub import base_for_adapter  # noqa: F401  (re-exported)

LLAMA_LIKE = {"llama", "mistral", "qwen2", "qwen3", "granite", "smollm3", "seed_oss", "arcee", "ernie4_5"}
GEMMA = {"gemma", "gemma2", "gemma3_text"}
OLMO = {"olmo2", "olmo3"}
MOE = {"mixtral", "qwen2_moe", "qwen3_moe"}
HYBRID = {"qwen3_5"}  # linear-attention layers with a recurrent state, between full-attention layers
SUPPORTED = LLAMA_LIKE | GEMMA | OLMO | MOE | HYBRID | {"phi3", "starcoder2"}
NAMES = ("Llama, Mistral, Qwen2/2.5/3, Qwen3.5, Qwen MoE, Mixtral, Gemma 1/2/3, Phi-3/3.5/4-mini, Granite, OLMo 2/3, "
         "StarCoder2, SmolLM3, Seed-OSS, DeepSeek-R1-Distill")


def say(msg: str):
    print(msg, file=sys.stderr, flush=True)


@dataclass
class Config:
    arch: str
    vocab_size: int
    hidden: int
    layers: int
    heads: int
    kv_heads: int
    head_dim: int
    inter: int
    eps: float
    rope_theta: float
    rope_scaling: dict | None
    max_pos: int
    tie_embeddings: bool
    eos_ids: list[int] = field(default_factory=list)
    rot_dim: int = 0                      # rotary dims per head (partial rotary < head_dim)
    orig_max_pos: int | None = None       # LongRoPE / YaRN original context
    norm_kind: str = "rms"                # rms | gemma | layer
    norm_style: str = "pre"               # pre | sandwich (Gemma 2/3) | post (OLMo 2)
    qk_norm: str | None = None            # head (Qwen3, Gemma 3) | full (OLMo 2)
    act: str = "silu"                     # silu | gelu_tanh | gelu | relu2
    gated: bool = True                    # SwiGLU/GeGLU vs plain MLP
    query_scale: float | None = None      # attention scale (default 1/sqrt(head_dim))
    attn_softcap: float | None = None
    final_softcap: float | None = None
    sliding_window: int | None = None
    sliding: list[bool] = field(default_factory=list)  # per layer: local (sliding-window) attention
    no_rope: list[bool] = field(default_factory=list)  # per layer: skip rotary (SmolLM3)
    local_rope_theta: float | None = None
    embed_scale: float = 1.0
    residual_scale: float = 1.0
    logits_div: float = 1.0
    # mixture of experts
    experts: int = 0
    top_k: int = 0
    norm_topk: bool = True
    moe_layers: list[bool] = field(default_factory=list)
    moe_inter: int = 0
    shared_expert: bool = False
    bnb: str | None = None                # bitsandbytes checkpoint: "4bit" (NF4/FP4) or "8bit"
    lq: bool = False                      # Kestrel Server quantized layout (imported GGUF: exact codes + block scales)
    # Qwen3.5: per layer, gated linear attention (True) or full attention (False); full attention has an output gate
    linear: list[bool] = field(default_factory=list)
    attn_gate: bool = False
    lin_k_heads: int = 0
    lin_v_heads: int = 0
    lin_k_dim: int = 0
    lin_v_dim: int = 0
    lin_conv: int = 4

    @property
    def kv_layers(self) -> int:
        """Layers that keep keys and values (all of them, except a hybrid model's linear-attention layers)."""
        return self.layers - sum(self.linear)

    @staticmethod
    def load(path: Path) -> "Config":
        c = json.loads((path / "config.json").read_text())
        arch = c.get("model_type", "")
        if arch in ("qwen3_5", "qwen3_5_text"):  # Qwen3.5: run its text model (chat); the vision tower isn't loaded
            tc = c.get("text_config") if isinstance(c.get("text_config"), dict) else c
            c = {**tc, "tie_word_embeddings": tc.get("tie_word_embeddings", c.get("tie_word_embeddings", False)),
                 "quantization_config": tc.get("quantization_config") or c.get("quantization_config")}
            arch = "qwen3_5"
            if (c.get("num_experts") or 0) > 0:
                raise ValueError("Kestrel Server runs the dense Qwen3.5 models (like Qwen/Qwen3.5-4B or -9B), not the mixture-of-experts ones yet.")
        if isinstance(c.get("text_config"), dict) and arch not in SUPPORTED:
            raise ValueError(f"This is a multimodal ({arch}) checkpoint. Kestrel Server runs text-only models — e.g. google/gemma-3-1b-it, "
                             "or the text version of this model if there is one.")
        if arch not in SUPPORTED:
            raise ValueError(f"Kestrel Server can't run '{arch}' models yet. Supported: {NAMES}.")
        qc = c.get("quantization_config") or {}
        if qc and qc.get("quant_method", "bitsandbytes") not in ("bitsandbytes", "launch"):
            raise ValueError(f"This checkpoint is quantized with {qc.get('quant_method')}, which Kestrel Server can't read yet (it reads full-precision "
                             "and bitsandbytes 4-bit/8-bit models, like Unsloth's). Use the regular or -bnb-4bit version.")
        heads = c["num_attention_heads"]
        head_dim = c.get("head_dim") or c["hidden_size"] // heads
        # Newer checkpoints keep rotary settings in "rope_parameters"; older ones use rope_theta + rope_scaling.
        rp = c.get("rope_parameters") or {}
        local_theta = None
        if "full_attention" in rp or "sliding_attention" in rp:  # per layer type (Gemma 3, OLMo 3)
            local_theta = (rp.get("sliding_attention") or {}).get("rope_theta")
            rp = rp.get("full_attention") or {}
        rs = c.get("rope_scaling")
        if isinstance(rs, dict) and ("full_attention" in rs or "sliding_attention" in rs):
            rs = rs.get("full_attention")
        kind = lambda d: (d or {}).get("rope_type") or (d or {}).get("type") or "default"  # noqa: E731
        rope_scaling = rs if kind(rs) not in ("default", None) else (rp if kind(rp) != "default" else None)
        if rope_scaling and kind(rope_scaling) in ("dynamic",):
            rope_scaling = None  # dynamic NTK only kicks in past the trained length; treat as default
        rope_theta = rp.get("rope_theta", c.get("rope_theta", 10000.0))
        prf = rp.get("partial_rotary_factor", c.get("partial_rotary_factor", 1.0))
        eos = c.get("eos_token_id")
        gen = path / "generation_config.json"
        if gen.exists():
            eos = json.loads(gen.read_text()).get("eos_token_id", eos)
        eos_ids = eos if isinstance(eos, list) else ([eos] if eos is not None else [])
        layers = c["num_hidden_layers"]
        cfg = Config(
            bnb=("4bit" if qc.get("load_in_4bit") or qc.get("_load_in_4bit") else "8bit" if qc.get("load_in_8bit") or qc.get("_load_in_8bit") else None) if qc else None,
            lq=qc.get("quant_method") == "launch",
            arch=arch,
            vocab_size=c["vocab_size"],
            hidden=c["hidden_size"],
            layers=layers,
            heads=heads,
            kv_heads=c.get("num_key_value_heads") or heads,
            head_dim=head_dim,
            inter=c.get("intermediate_size") or 4 * c["hidden_size"],
            eps=c.get("rms_norm_eps", c.get("norm_epsilon", c.get("layer_norm_eps", 1e-6))),
            rope_theta=rope_theta,
            rope_scaling=rope_scaling,
            max_pos=c.get("max_position_embeddings", 4096),
            tie_embeddings=bool(c.get("tie_word_embeddings", False)),
            eos_ids=[int(e) for e in eos_ids if e is not None],
            rot_dim=int(head_dim * prf) // 2 * 2,
            orig_max_pos=(rope_scaling or {}).get("original_max_position_embeddings") or c.get("original_max_position_embeddings"),
        )
        if c.get("layer_types"):
            cfg.sliding = [t == "sliding_attention" for t in c["layer_types"]]
        if c.get("sliding_window") and c.get("use_sliding_window", True) is not False and not cfg.sliding and arch in ("mistral", "starcoder2", "mixtral", "phi3"):
            cfg.sliding = [True] * layers
        if arch in GEMMA:
            Config._gemma(cfg, c, arch, local_theta)
        if arch in OLMO:
            cfg.norm_style, cfg.qk_norm = "post", "full"
            if arch == "olmo3" and local_theta:
                cfg.local_rope_theta = None  # OLMo 3 uses one rotary base for both layer types
        if arch == "qwen3" or arch == "qwen3_moe":
            cfg.qk_norm = "head"
        if arch == "qwen3_5":
            # Zero-centred norms (scale 1 + w, as Gemma's), per-head q/k norms, a sigmoid gate on the attention output,
            # rotary on the first quarter of each head (its multi-axis rotary is plain rotary for text).
            cfg.norm_kind, cfg.qk_norm, cfg.attn_gate = "gemma", "head", True
            kinds = c.get("layer_types") or ["full_attention" if (i + 1) % c.get("full_attention_interval", 4) == 0 else "linear_attention" for i in range(layers)]
            cfg.linear = [t == "linear_attention" for t in kinds]
            cfg.lin_k_heads, cfg.lin_v_heads = c["linear_num_key_heads"], c["linear_num_value_heads"]
            cfg.lin_k_dim, cfg.lin_v_dim, cfg.lin_conv = c["linear_key_head_dim"], c["linear_value_head_dim"], c.get("linear_conv_kernel_dim", 4)
            cfg.sliding = []
        if arch == "granite":
            cfg.embed_scale = c.get("embedding_multiplier", 1.0)
            cfg.residual_scale = c.get("residual_multiplier", 1.0)
            cfg.query_scale = c.get("attention_multiplier")
            cfg.logits_div = c.get("logits_scaling", 1.0)
        if arch == "starcoder2":
            cfg.norm_kind, cfg.gated, cfg.act = "layer", False, "gelu_tanh"
        if arch == "arcee":
            cfg.gated, cfg.act = False, "relu2"
        if arch == "smollm3" and c.get("no_rope_layers"):
            cfg.no_rope = [not bool(x) for x in c["no_rope_layers"]]
        if arch in MOE:
            cfg.experts = c.get("num_local_experts") or c.get("num_experts") or 0
            cfg.top_k = c.get("num_experts_per_tok", 2)
            cfg.norm_topk = True if arch == "mixtral" else bool(c.get("norm_topk_prob", arch == "qwen3_moe"))
            cfg.moe_inter = c.get("moe_intermediate_size") or cfg.inter
            only = set(c.get("mlp_only_layers") or [])
            step = c.get("decoder_sparse_step", 1) or 1
            cfg.moe_layers = [i not in only and (i + 1) % step == 0 for i in range(layers)]
            cfg.shared_expert = arch == "qwen2_moe" and bool(c.get("shared_expert_intermediate_size"))
        if cfg.sliding and any(cfg.sliding):
            cfg.sliding_window = c.get("sliding_window")
        if not cfg.sliding_window:
            cfg.sliding = []
        return cfg

    @staticmethod
    def _gemma(cfg: "Config", c: dict, arch: str, local_theta):
        layers = cfg.layers
        if not cfg.sliding:
            if arch == "gemma2":
                cfg.sliding = [i % 2 == 0 for i in range(layers)]
            elif arch == "gemma3_text":
                pat = c.get("sliding_window_pattern", 6)
                cfg.sliding = [(i + 1) % pat != 0 for i in range(layers)]
        q = c.get("query_pre_attn_scalar")
        cfg.norm_kind = "gemma"
        cfg.act = "gelu_tanh"
        cfg.query_scale = q ** -0.5 if q else None
        cfg.attn_softcap = c.get("attn_logit_softcapping") if arch == "gemma2" else None
        cfg.final_softcap = c.get("final_logit_softcapping")
        cfg.local_rope_theta = (local_theta or c.get("rope_local_base_freq")) if arch == "gemma3_text" else None
        cfg.norm_style = "pre" if arch == "gemma" else "sandwich"
        cfg.qk_norm = "head" if arch == "gemma3_text" else None
        cfg.embed_scale = cfg.hidden ** 0.5
        cfg.tie_embeddings = True


# ---------------- device ----------------
def total_ram() -> int:
    try:
        if os.name == "nt":
            import ctypes

            class MS(ctypes.Structure):
                _fields_ = [("len", ctypes.c_ulong), ("load", ctypes.c_ulong), ("total", ctypes.c_ulonglong), ("avail", ctypes.c_ulonglong),
                            ("tp", ctypes.c_ulonglong), ("ap", ctypes.c_ulonglong), ("tv", ctypes.c_ulonglong), ("av", ctypes.c_ulonglong), ("x", ctypes.c_ulonglong)]
            m = MS()
            m.len = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return int(m.avail)
        return os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
    except Exception:  # noqa: BLE001
        return 0


# Weights a text model doesn't use: Qwen3.5's vision tower and its multi-token-prediction head.
SKIP_WEIGHTS = ("model.visual.", "visual.", "mtp.", "model.mtp.")


def weight_numel(path: Path) -> int:
    n = 0
    for f in sorted(path.glob("*.safetensors")):
        with open(f, "rb") as fh:
            hlen = int.from_bytes(fh.read(8), "little")
            meta = json.loads(fh.read(hlen))
        packed = {k.split(".quant_state.")[0] for k in meta if ".quant_state." in k}
        for k, v in meta.items():
            if k.startswith(SKIP_WEIGHTS):
                continue
            if k == "__metadata__" or any(x in k for x in (".absmax", ".quant_map", ".nested_", ".quant_state.")) or k.endswith((".SCB", ".weight_format", ".lq_scale", ".lq_offset", ".lq_info")):
                continue
            n += math.prod(v["shape"]) * (2 if k in packed or (k.endswith(".lq_codes") and v["dtype"] == "U8") else 1)
    if not n:
        n = sum(f.stat().st_size for f in path.glob("pytorch_model*.bin")) // 2
    return n


def pick_device(want: str | None, cfg: Config, path: Path, max_ctx: int):
    """Best device that can actually hold and run this model.
    Returns (device, dtype, note, quant, ctx): quant is None, "int8" or "int4"; ctx may be smaller than asked so the GPU fits."""
    force = os.environ.get("LAUNCH_QUANT", "").lower()  # int8 | int4 | off
    r = _pick_device(want, cfg, path, max_ctx, force)
    dev, dtype, note, q = r[:4]
    ctx = r[4] if len(r) > 4 else max_ctx
    q = q if isinstance(q, str) else ("int8" if q else None)
    return dev, dtype, note, q, ctx


def _pick_device(want, cfg, path, max_ctx, force):
    numel = weight_numel(path)
    big = cfg.vocab_size * cfg.hidden  # the largest matrix (embeddings / lm_head), dequantized one at a time
    kv = 2 * cfg.kv_layers * cfg.kv_heads * max_ctx * cfg.head_dim
    if want and want != "auto":
        dev = torch.device(want)
        if dev.type == "cpu":
            return dev, torch.float32 if numel * 4 < total_ram() * 0.8 or not total_ram() else torch.bfloat16, "", force == "int8"
        return dev, torch.float16 if dev.type == "mps" else (torch.bfloat16 if torch.cuda.get_device_capability(dev)[0] >= 8 else torch.float16), "", force == "int8"
    note = ""
    if torch.cuda.is_available():
        try:
            name = torch.cuda.get_device_name(0)
            cap = torch.cuda.get_device_capability(0)
            torch.ones(4, device="cuda").mul_(2).sum().item()  # fails if this PyTorch build lacks kernels for the card
            bf16 = cap[0] >= 8  # bf16 is native from RTX 30xx / A100 on; older cards use fp16
            dtype = torch.bfloat16 if bf16 else torch.float16
            if cfg.norm_kind == "gemma" and not bf16:
                dtype = torch.float32  # Gemma overflows in fp16
            el = 4 if dtype == torch.float32 else 2
            fbytes = sum(f.stat().st_size for f in path.glob("*.safetensors"))
            wbytes = fbytes * 1.05 if cfg.lq else numel * (0.55 if cfg.bnb == "4bit" else el)  # quantized weights stay quantized on the GPU
            size = wbytes + kv * el + 400 * 2**20
            q_size = numel + kv * el + big * el + 600 * 2**20  # 8-bit weights + the biggest matrix dequantized
            free, _ = torch.cuda.mem_get_info()
            gb = lambda b: f"{b / 2**30:.1f} GB"  # noqa: E731
            if size <= free * 0.95 and force not in ("int8", "int4"):
                return torch.device("cuda"), dtype, f"GPU {name}", False
            if q_size <= free * 0.95 and force not in ("off", "int4"):
                return (torch.device("cuda"), dtype, f"{name}: full-size weights need {gb(size)} but {gb(free)} is free — "
                        "using 8-bit weights so the model fits on the GPU (about half the memory, nearly the same quality).", "int8")
            # Still too big: 4-bit weights (a quarter of the memory), then a shorter context, before giving up on the GPU.
            already4 = cfg.lq or cfg.bnb == "4bit"
            # 4-bit matrices are expanded ~16M values at a time inside each matmul, so only a slice needs room, not the whole embedding.
            q4 = lambda ctx: (wbytes if already4 else numel * 0.5625) + 2 * cfg.kv_layers * cfg.kv_heads * ctx * cfg.head_dim * el + min(big, 1 << 24) * el + 600 * 2**20  # noqa: E731
            if force != "off":
                for ctx in [max_ctx] + [c for c in (8192, 4096) if c < max_ctx]:  # under 4K, Kestrel's own instructions and tools don't fit
                    if q4(ctx) <= free * 0.95:
                        how = "4-bit weights" if not already4 else "its 4-bit weights"
                        short = f" and a {ctx:,}-token context (instead of {max_ctx:,})" if ctx < max_ctx else ""
                        return (torch.device("cuda"), dtype, f"{name}: {gb(free)} free — using {how}{short} so the model runs on the GPU "
                                "(much faster than the CPU; slightly lower quality than full size).", None if already4 else "int4", ctx)
            note = (f"{name} has {gb(free)} free but this model needs about {gb(q4(min(4096, max_ctx)))} even with 4-bit weights and a short context"
                    + (" (Gemma needs full precision on this card)" if dtype == torch.float32 else "") + " — running on the CPU instead. "
                    "Pick a smaller model to use the GPU.")
        except Exception as e:  # noqa: BLE001
            note = f"The GPU can't run this PyTorch build ({str(e).splitlines()[0][:120]}) — running on the CPU. Settings → Reinstall runtime may fix it."
    elif getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return torch.device("mps"), torch.float16 if cfg.norm_kind != "gemma" else torch.float32, "Apple GPU", force == "int8"
    ram = total_ram()
    dtype = torch.float32 if not ram or numel * 4 < ram * 0.8 else torch.bfloat16  # halve memory when RAM is tight
    return torch.device("cpu"), dtype, note, force == "int8"


# ---------------- math ----------------
def rms_norm(x: torch.Tensor, w: torch.Tensor, b, eps: float) -> torch.Tensor:
    xf = x.float()
    xf = xf * torch.rsqrt(xf.pow(2).mean(-1, keepdim=True) + eps)
    return (xf.to(x.dtype)) * w


def gemma_norm(x: torch.Tensor, w: torch.Tensor, b, eps: float) -> torch.Tensor:
    xf = x.float()
    xf = xf * torch.rsqrt(xf.pow(2).mean(-1, keepdim=True) + eps)
    return (xf * (1.0 + w.float())).to(x.dtype)


def layer_norm(x: torch.Tensor, w: torch.Tensor, b, eps: float) -> torch.Tensor:
    return F.layer_norm(x.float(), (x.shape[-1],), w.float(), None if b is None else b.float(), eps).to(x.dtype)


class QW:
    """An 8-bit weight matrix with one scale per output row (weight-only quantization).
    Halves GPU memory versus bf16 with almost no quality loss; dequantized one matrix at a time in each matmul."""
    __slots__ = ("q", "s")

    def __init__(self, q: torch.Tensor, s: torch.Tensor):
        self.q, self.s = q, s

    @staticmethod
    def quantize(t: torch.Tensor) -> "QW":
        f = t.float()
        s = (f.abs().amax(dim=1) / 127.0).clamp(min=1e-10)
        return QW((f / s[:, None]).round_().clamp_(-127, 127).to(torch.int8), s)

    def to(self, device) -> "QW":
        return QW(self.q.to(device), self.s.to(device))

    def deq(self, dtype) -> torch.Tensor:
        return self.q.to(dtype) * self.s.to(dtype)[:, None]

    def rows(self, idx, dtype) -> torch.Tensor:
        return self.q[idx].to(dtype) * self.s[idx].to(dtype)[..., None]

    def split(self, sizes, dim=0):
        assert dim == 0
        return [QW(q, s) for q, s in zip(self.q.split(sizes), self.s.split(sizes))]

    def chunk(self, n, dim=0):
        assert dim == 0
        return [QW(q, s) for q, s in zip(self.q.chunk(n), self.s.chunk(n))]

    @property
    def shape(self):
        return self.q.shape


# The 16 NF4 levels (normal-float 4-bit, as in QLoRA / bitsandbytes).
NF4 = torch.tensor([-1.0, -0.6961928009986877, -0.5250730514526367, -0.39491748809814453, -0.28444138169288635, -0.18477343022823334,
                    -0.09105003625154495, 0.0, 0.07958029955625534, 0.16093020141124725, 0.24611230194568634, 0.33791524171829224,
                    0.44070982933044434, 0.5626170039176941, 0.7229568362236023, 1.0])


class QW4:
    """A bitsandbytes 4-bit (NF4/FP4) matrix kept packed on the GPU: two 4-bit codes per byte, one scale per block.
    About a quarter of bf16's memory; expanded a slice of rows at a time inside each matmul."""
    __slots__ = ("p", "qmap", "absmax", "bs")

    def __init__(self, p, qmap, absmax, bs):
        self.p, self.qmap, self.absmax, self.bs = p, qmap, absmax, bs  # p [rows, cols/2] uint8, absmax [rows, cols/bs]

    @property
    def shape(self):
        return (self.p.shape[0], self.p.shape[1] * 2)

    def to(self, device) -> "QW4":
        return QW4(self.p.to(device), self.qmap.to(device), self.absmax.to(device), self.bs)

    @staticmethod
    def quantize(t: torch.Tensor, device, bs: int = 64) -> "QW4 | None":
        """Full-precision weights → NF4 (4-bit) with one scale per 64 values, done on the target device a slice of rows
        at a time so it needs little extra memory. For GPUs too small for 8-bit weights. None if the columns don't split into blocks."""
        rows, cols = t.shape
        if cols % bs or cols % 2:
            return None
        qmap = NF4.to(device)
        mids = (qmap[1:] + qmap[:-1]) / 2
        step = max(1, (1 << 24) // cols)  # ~16M values per slice
        ps, ams = [], []
        for r in range(0, rows, step):
            f = t[r:r + step].to(device=device, dtype=torch.float32)
            n = f.shape[0]
            b = f.view(n, cols // bs, bs)
            am = b.abs().amax(-1).clamp_(min=1e-10)
            idx = torch.bucketize((b / am[..., None]).view(n, cols), mids).to(torch.uint8).view(n, cols // 2, 2)
            ps.append((idx[..., 0] << 4) | idx[..., 1])
            ams.append(am)
            del f, b, idx
        return QW4(torch.cat(ps), qmap, torch.cat(ams), bs)

    def deq(self, dtype, r0=0, r1=None) -> torch.Tensor:
        p = self.p[r0:r1]
        idx = torch.stack((p >> 4, p & 15), -1).view(p.shape[0], -1).long()
        v = self.qmap.to(dtype)[idx]
        return (v.view(p.shape[0], -1, self.bs) * self.absmax[r0:r1].to(dtype)[:, :, None]).view(p.shape[0], -1)

    def rows(self, idx, dtype) -> torch.Tensor:
        return QW4(self.p[idx].reshape(-1, self.p.shape[1]), self.qmap, self.absmax[idx].reshape(-1, self.absmax.shape[1]), self.bs).deq(dtype).view(*idx.shape, -1)

    def split(self, sizes, dim=0):
        return [QW4(p, self.qmap, a, self.bs) for p, a in zip(self.p.split(sizes), self.absmax.split(sizes))]

    def chunk(self, n, dim=0):
        return [QW4(p, self.qmap, a, self.bs) for p, a in zip(self.p.chunk(n), self.absmax.chunk(n))]


class QB:
    """Block-quantized weights as stored in a GGUF (Q4_K, Q5_K, Q6_K, Q8_0, Q4_0 …): integer codes plus a float scale
    (and offset) per block of 16/32 values — exactly the model's numbers, no re-rounding. 4-bit codes are packed two per byte."""
    __slots__ = ("c", "s", "o", "bs", "bits", "lo", "cols")

    def __init__(self, c, s, o, bs, bits, lo, cols):
        self.c, self.s, self.o, self.bs, self.bits, self.lo, self.cols = c, s, o, bs, bits, lo, cols

    @property
    def shape(self):
        return (self.c.shape[0], self.cols)

    def to(self, device) -> "QB":
        return QB(self.c.to(device), self.s.to(device), None if self.o is None else self.o.to(device), self.bs, self.bits, self.lo, self.cols)

    def _sub(self, sel) -> "QB":
        return QB(self.c[sel], self.s[sel], None if self.o is None else self.o[sel], self.bs, self.bits, self.lo, self.cols)

    def deq(self, dtype, r0=0, r1=None) -> torch.Tensor:
        c = self.c[r0:r1]
        r = c.shape[0]
        if self.bits == 4:
            v = torch.stack((c >> 4, c & 15), -1).view(r, -1).to(dtype)
            if self.lo:
                v = v + self.lo
        else:
            v = c.to(dtype)
        v = v.view(r, -1, self.bs) * self.s[r0:r1].to(dtype)[:, :, None]
        if self.o is not None:
            v = v + self.o[r0:r1].to(dtype)[:, :, None]
        return v.view(r, -1)

    def rows(self, idx, dtype) -> torch.Tensor:
        return self._sub(idx.reshape(-1)).deq(dtype).view(*idx.shape, -1)

    def split(self, sizes, dim=0):
        out, a = [], 0
        for n in sizes:
            out.append(self._sub(slice(a, a + n)))
            a += n
        return out

    def chunk(self, n, dim=0):
        step = -(-self.c.shape[0] // n)
        return [self._sub(slice(i, i + step)) for i in range(0, self.c.shape[0], step)]


def lq_load(raw: dict) -> dict:
    """Kestrel Server's quantized layout (from GGUF imports) → {name: ("lq", c, s, o, bs, bits, lo, cols)}, other tensors as they are."""
    out = {}
    for k, t in raw.items():
        if k.endswith(".lq_codes"):
            base = k[: -len(".lq_codes")]
            info = json.loads(bytes(raw[base + ".lq_info"].tolist()).decode())
            out[base] = ("lq", t, raw[base + ".lq_scale"].float(), raw[base + ".lq_offset"].float() if base + ".lq_offset" in raw else None,
                         info["bs"], info["bits"], info.get("lo", 0), info["shape"][-1])
        elif not k.endswith((".lq_scale", ".lq_offset", ".lq_info")):
            out[k] = t
    return out


def bnb_load(raw: dict) -> dict:
    """bitsandbytes tensors → {name: float tensor | ("4bit", packed, quant_map, absmax[float], blocksize, shape)}."""
    states = {k.split(".quant_state.")[0]: k for k in raw if ".quant_state." in k}
    out = {}
    for k, t in raw.items():
        if isinstance(t, tuple):
            out[k] = t
            continue
        if any(x in k for x in (".absmax", ".quant_map", ".nested_", ".quant_state.")) or k.endswith((".SCB", ".weight_format")):
            continue
        if k in states:
            qs = json.loads(bytes(raw[states[k]].tolist()).decode())
            absmax = raw[k + ".absmax"]
            if k + ".nested_absmax" in raw:  # double quantization: the block scales are themselves 8-bit
                nb = qs["nested_blocksize"]
                a = raw[k + ".nested_quant_map"].float()[absmax.long()]
                pad = (-a.numel()) % nb
                a = (F.pad(a, (0, pad)).view(-1, nb) * raw[k + ".nested_absmax"].float()[:, None]).view(-1)[: absmax.numel()]
                absmax = a + qs.get("nested_offset", 0.0)
            out[k] = ("4bit", t, raw[k + ".quant_map"].float(), absmax.float(), qs["blocksize"], tuple(qs["shape"]))
        elif k.endswith(".weight") and k[: -len("weight")] + "SCB" in raw:  # LLM.int8: int8 rows with a scale each
            out[k] = t.float() * (raw[k[: -len("weight")] + "SCB"].float()[:, None] / 127.0)
        else:
            out[k] = t
    return out


def unpack4(spec) -> torch.Tensor:
    _, p, qmap, absmax, bs, shape = spec
    pf = p.view(-1)
    v = qmap[torch.stack((pf >> 4, pf & 15), 1).view(-1).long()]
    n = math.prod(shape)
    v = F.pad(v[:n], (0, (-n) % bs)).view(-1, bs) * absmax[:, None]
    return v.view(-1)[:n].view(shape)


def lin(x: torch.Tensor, w, b=None) -> torch.Tensor:
    if isinstance(w, (QW4, QB)):  # expand ~16M weights at a time so big matrices (lm_head) don't need a full bf16 copy
        rows, cols = w.shape
        step = max(1, (1 << 24) // cols)
        out = torch.cat([F.linear(x, w.deq(x.dtype, r, r + step)) for r in range(0, rows, step)], dim=-1)
        return out + b if b is not None else out
    return F.linear(x, w.deq(x.dtype) if isinstance(w, QW) else w, b)


NORMS = {"rms": rms_norm, "gemma": gemma_norm, "layer": layer_norm}
ACTS = {"silu": F.silu, "gelu_tanh": lambda t: F.gelu(t, approximate="tanh"), "gelu": F.gelu, "relu2": lambda t: torch.relu(t).square()}


def rope_inv_freq(cfg: Config, theta: float | None = None, scaling: bool = True, long: bool = False) -> tuple[torch.Tensor, float]:
    """Inverse frequencies for the rotary dims, and the attention scaling factor applied to cos/sin."""
    d = cfg.rot_dim or cfg.head_dim
    base = theta or cfg.rope_theta
    inv = 1.0 / (base ** (torch.arange(0, d, 2, dtype=torch.float64) / d))
    rs = (cfg.rope_scaling or {}) if scaling else {}
    kind = rs.get("rope_type") or rs.get("type")
    mscale = 1.0
    if kind == "llama3":
        factor = rs["factor"]
        low, high = rs.get("low_freq_factor", 1.0), rs.get("high_freq_factor", 4.0)
        old = rs.get("original_max_position_embeddings", 8192)
        low_wl, high_wl = old / low, old / high
        wl = 2 * math.pi / inv
        scaled = torch.where(wl > low_wl, inv / factor, inv)
        smooth = (old / wl - low) / (high - low)
        mid = (1 - smooth) * scaled / factor + smooth * scaled
        is_mid = (wl <= low_wl) & (wl >= high_wl)
        inv = torch.where(is_mid, mid, scaled)
    elif kind == "linear":
        inv = inv / rs["factor"]
    elif kind == "launch_freq_factors":  # per-dimension divisors (Llama 3.x models imported from GGUF)
        inv = inv / torch.tensor(rs["factors"], dtype=torch.float64)[: inv.numel()]
    elif kind == "yarn":
        factor = rs["factor"]
        orig = rs.get("original_max_position_embeddings") or cfg.orig_max_pos or cfg.max_pos
        mscale = rs.get("attention_factor") or (0.1 * math.log(factor) + 1.0 if factor > 1 else 1.0)
        bf, bs = rs.get("beta_fast", 32), rs.get("beta_slow", 1)

        def corr(n):
            return (d * math.log(orig / (n * 2 * math.pi))) / (2 * math.log(base))
        lo, hi = corr(bf), corr(bs)
        if rs.get("truncate", True):
            lo, hi = math.floor(lo), math.ceil(hi)
        lo, hi = max(lo, 0), min(hi, d - 1)
        if lo == hi:
            hi += 0.001
        ramp = ((torch.arange(d // 2, dtype=torch.float64) - lo) / (hi - lo)).clamp(0, 1)
        extra = 1 - ramp
        inv = (inv / factor) * (1 - extra) + inv * extra
    elif kind in ("longrope", "su"):
        orig = rs.get("original_max_position_embeddings") or cfg.orig_max_pos or cfg.max_pos
        ext = torch.tensor(rs["long_factor"] if long else rs["short_factor"], dtype=torch.float64)
        inv = inv / ext
        factor = rs.get("factor") or cfg.max_pos / orig
        mscale = rs.get("attention_factor") or (math.sqrt(1 + math.log(factor) / math.log(orig)) if factor > 1 else 1.0)
    return inv.float(), mscale


def apply_rope(x: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor) -> torch.Tensor:
    # x: [b, h, t, d]; cos/sin: [t, r] with r <= d (partial rotary rotates the first r dims)
    r = cos.shape[-1]
    if r < x.shape[-1]:
        return torch.cat((apply_rope(x[..., :r], cos, sin), x[..., r:]), dim=-1)
    half = r // 2
    x1, x2 = x[..., :half], x[..., half:]
    rot = torch.cat((-x2, x1), dim=-1)
    return x * cos + rot * sin


# ---------------- gated linear attention (Qwen3.5's Gated DeltaNet) ----------------
# Each head keeps a [key_dim, value_dim] memory S. Per token: S ← S·exp(g); S ← S + k ⊗ β(v − Sᵀk); out = Sᵀq.
# q and k arrive L2-normalised (q also scaled by 1/√key_dim), everything in float32; shapes [heads, tokens, dim].
def delta_rule_steps(q, k, v, g, beta, S):
    out = torch.empty_like(v)
    for t in range(q.shape[1]):
        S = S * g[:, t].exp()[:, None, None]
        kv_mem = (S * k[:, t, :, None]).sum(-2)
        delta = (v[:, t] - kv_mem) * beta[:, t, None]
        S = S + k[:, t, :, None] * delta[:, None, :]
        out[:, t] = (S * q[:, t, :, None]).sum(-2)
    return out, S


def delta_rule_chunked(q, k, v, g, beta, S, chunk: int = 64):
    """The same recurrence, 64 tokens at a time with matrix products (for prompts). Follows the reference
    implementation (transformers' torch_chunk_gated_delta_rule)."""
    h, n, dk = k.shape
    pad = (-n) % chunk
    if pad:
        q, k, v = (F.pad(x, (0, 0, 0, pad)) for x in (q, k, v))
        g, beta = (F.pad(x, (0, pad)) for x in (g, beta))
    m = q.shape[1] // chunk
    v_beta, k_beta = v * beta[..., None], k * beta[..., None]
    q, k, k_beta, v_beta = (x.reshape(h, m, chunk, x.shape[-1]) for x in (q, k, k_beta, v_beta))
    cum = g.reshape(h, m, chunk).cumsum(-1)
    upper = torch.ones(chunk, chunk, dtype=torch.bool, device=q.device).triu(1)
    pair = (cum[..., :, None] - cum[..., None, :]).masked_fill(upper, float("-inf")).exp()
    ut = (k_beta @ k.transpose(-1, -2)) * pair
    intra = (q @ k.transpose(-1, -2)) * pair
    new_v = torch.linalg.solve_triangular(ut, v_beta, upper=False, unitriangular=True)
    k_cum = torch.linalg.solve_triangular(ut, k_beta * cum.exp()[..., None], upper=False, unitriangular=True)
    q = q * cum.exp()[..., None]
    k = k * (cum[..., -1:] - cum).exp()[..., None]
    decay = cum[..., -1].exp()[..., None, None]
    out = torch.empty_like(new_v)
    for i in range(m):
        vn = new_v[:, i] - k_cum[:, i] @ S
        out[:, i] = q[:, i] @ S + intra[:, i] @ vn
        S = S * decay[:, i] + k[:, i].transpose(-1, -2) @ vn
    return out.reshape(h, m * chunk, -1)[:, :n], S


# ---------------- LoRA adapters (e.g. fine-tunes saved by Unsloth / PEFT) ----------------
def is_adapter(path: Path) -> bool:
    return (path / "adapter_config.json").exists() and not (path / "config.json").exists()


def adapter_base(path: Path) -> Path:
    """Where the adapter's base model is: a downloaded model (by its Hugging Face id) or a local path."""
    from .hub import local_dir
    cfg = json.loads((path / "adapter_config.json").read_text())
    raw = cfg.get("base_model_name_or_path") or ""
    for cand in (raw, base_for_adapter(raw)):
        p = Path(cand).expanduser()
        if cand and p.exists() and (p / "config.json").exists():
            return p
        if cand and cand.count("/") == 1 and (local_dir(cand) / "config.json").exists():
            return local_dir(cand)
    raise FileNotFoundError(f"This LoRA adapter is for {base_for_adapter(raw) or 'an unknown base model'}, which isn't downloaded. "
                            f"Download {base_for_adapter(raw)} in Kestrel Server first." if raw and "/" in raw and not Path(raw).is_absolute() else
                            f"This LoRA adapter's base model ({raw or 'not set'}) isn't on this PC. Set base_model_name_or_path in "
                            "adapter_config.json to its Hugging Face id (e.g. Qwen/Qwen2.5-Coder-7B-Instruct) and download that model.")


class Adapter:
    """A PEFT LoRA adapter merged into the base weights as they load: W += (B @ A) * alpha / r."""

    def __init__(self, path: Path):
        import re
        cfg = json.loads((path / "adapter_config.json").read_text())
        if cfg.get("peft_type", "LORA") != "LORA":
            raise ValueError(f"{cfg.get('peft_type')} adapters aren't supported — only LoRA. Merge it in your training tool and add the merged model.")
        if cfg.get("use_dora"):
            raise ValueError("DoRA adapters aren't supported yet. Merge it in your training tool (e.g. Unsloth save_pretrained_merged) and add the merged model.")
        self.r, self.alpha, self.rs = cfg["r"], cfg.get("lora_alpha", cfg["r"]), bool(cfg.get("use_rslora"))
        self.rank_pat, self.alpha_pat = cfg.get("rank_pattern") or {}, cfg.get("alpha_pattern") or {}
        self.re = re
        files = [path / "adapter_model.safetensors"] if (path / "adapter_model.safetensors").exists() else [path / "adapter_model.bin"]
        if not files[0].exists():
            raise FileNotFoundError("The adapter folder has no adapter_model.safetensors.")
        if files[0].suffix == ".safetensors":
            from safetensors.torch import load_file
            raw = load_file(str(files[0]))
        else:
            raw = torch.load(str(files[0]), map_location="cpu", weights_only=True)
        self.pairs: dict[str, dict] = {}
        self.full: dict[str, torch.Tensor] = {}
        for k, t in raw.items():
            k = k[len("base_model.model."):] if k.startswith("base_model.model.") else k
            for tag, slot in ((".lora_A.", "A"), (".lora_B.", "B"), (".lora_embedding_A", "eA"), (".lora_embedding_B", "eB")):
                if tag in k:
                    mod = k.split(tag)[0]
                    self.pairs.setdefault(mod + ".weight", {"mod": mod})[slot] = t
                    break
            else:
                key = k.replace(".modules_to_save.default", "").replace(".original_module", "")
                if key.endswith((".weight", ".bias")):
                    self.full[key] = t  # trained-in full weights (e.g. resized embeddings / lm_head)
        self.unused = set(self.pairs) | set(self.full)

    def _scale(self, mod: str) -> float:
        def pat(d, default):
            for p, v in d.items():
                if self.re.fullmatch(rf"(.*\.)?{p}", mod):
                    return v
            return default
        r, a = pat(self.rank_pat, self.r), pat(self.alpha_pat, self.alpha)
        return a / math.sqrt(r) if self.rs else a / r

    def apply(self, key: str, t: torch.Tensor) -> torch.Tensor:
        if key in self.full:
            self.unused.discard(key)
            return self.full[key]
        p = self.pairs.get(key)
        if not p:
            return t
        self.unused.discard(key)
        sc = self._scale(p["mod"])
        if "A" in p:
            delta = p["B"].float() @ p["A"].float()
        else:  # embedding LoRA: A [r, vocab], B [hidden, r]
            delta = (p["eB"].float() @ p["eA"].float()).T
        return (t.float() + delta * sc).to(t.dtype)


class Model:
    """Weights + forward pass. One sequence at a time, with a KV cache."""

    def __init__(self, path: Path, device: str | None = None, max_ctx: int = 8192):
        self.path = Path(path)
        self.adapter = None
        if is_adapter(self.path):  # a LoRA fine-tune: load its base model and merge the adapter in
            self.adapter = Adapter(self.path)
            self.path = adapter_base(self.path)
            say(f"LoRA adapter on {self.path.name.replace('--', '/', 1)} — merging it into the base weights.")
        self.cfg = c = Config.load(self.path)
        self.max_ctx = min(max_ctx, c.max_pos)
        self.device, self.dtype, self.note, self.quant, self.max_ctx = pick_device(device, c, self.path, self.max_ctx)
        self.int8 = self.quant == "int8"
        if self.note:
            say(self.note)
        self.w = self._load_weights()
        if self.adapter and self.adapter.unused:
            missing = sorted(self.adapter.unused)[:3]
            raise ValueError(f"This adapter doesn't match its base model (no base weights for {', '.join(missing)}…). Check base_model_name_or_path.")
        self._normalise_names()
        if "lm_head.weight" not in self.w:
            self.w["lm_head.weight"] = self.w["model.embed_tokens.weight"]
        t = torch.arange(self.max_ctx, device=self.device, dtype=torch.float32)

        def table(args):
            inv, mscale = args
            freqs = torch.outer(t, inv.to(self.device))
            emb = torch.cat((freqs, freqs), dim=-1)
            return (emb.cos() * mscale).to(self.dtype), (emb.sin() * mscale).to(self.dtype)
        self.cos, self.sin = table(rope_inv_freq(c))
        kind = (c.rope_scaling or {}).get("rope_type") or (c.rope_scaling or {}).get("type")
        self.longrope = kind in ("longrope", "su")
        if self.longrope:  # Phi-3: short factors up to the original length, long factors past it
            self.cos_long, self.sin_long = table(rope_inv_freq(c, long=True))
            self.long_from = (c.rope_scaling or {}).get("original_max_position_embeddings") or c.orig_max_pos or c.max_pos
        # Gemma 3 sliding-window layers use their own rotary base, without scaling.
        self.cos_l, self.sin_l = table(rope_inv_freq(c, c.local_rope_theta, scaling=False)) if c.local_rope_theta else (self.cos, self.sin)
        self.norm = NORMS[c.norm_kind]
        self.act = ACTS[c.act]
        # Keys and values for the attention layers; a hybrid model's linear-attention layers keep a small state instead.
        self.kv_slot = {i: j for j, i in enumerate(i for i in range(c.layers) if not (c.linear and c.linear[i]))}
        shape = (max(1, len(self.kv_slot)), 1, c.kv_heads, self.max_ctx, c.head_dim)
        self.k_cache = torch.zeros(shape, dtype=self.dtype, device=self.device)
        self.v_cache = torch.zeros(shape, dtype=self.dtype, device=self.device)
        self.cached: list[int] = []  # token ids currently in the cache (prefix reuse)
        self.hybrid = bool(c.linear and any(c.linear))
        if self.hybrid:
            self.lin_slot = {i: j for j, i in enumerate(i for i in range(c.layers) if c.linear[i])}
            conv_dim = 2 * c.lin_k_heads * c.lin_k_dim + c.lin_v_heads * c.lin_v_dim
            self.conv_state = torch.zeros(len(self.lin_slot), conv_dim, c.lin_conv - 1, dtype=self.dtype, device=self.device)
            self.rec_state = torch.zeros(len(self.lin_slot), c.lin_v_heads, c.lin_k_dim, c.lin_v_dim, dtype=torch.float32, device=self.device)
            self.state_pos = 0  # tokens the recurrent state has consumed
            self.snaps: dict[int, tuple] = {}  # position → saved state, so a later request can resume from a shared prefix

    def _load_weights(self) -> dict[str, torch.Tensor]:
        files = sorted(self.path.glob("*.safetensors"))
        w = {}
        if files:
            from safetensors import safe_open
            for f in files:
                with safe_open(str(f), framework="pt", device="cpu") as sf:
                    if self.cfg.bnb or self.cfg.lq:
                        raw = {k: sf.get_tensor(k) for k in sf.keys() if not k.startswith(SKIP_WEIGHTS)}
                        for k, t in bnb_load(lq_load(raw)).items():
                            w[k] = self._place_bnb(k, t)
                    else:
                        for k in sf.keys():
                            if not k.startswith(SKIP_WEIGHTS):
                                w[k] = self._place(k, sf.get_tensor(k))
            return w
        bins = sorted(self.path.glob("pytorch_model*.bin"))
        if not bins:
            raise FileNotFoundError(f"No .safetensors or pytorch_model.bin weights in {self.path}")
        for f in bins:
            for k, v in torch.load(str(f), map_location="cpu", weights_only=True).items():
                w[k] = self._place(k, v)
        return w

    def _place_bnb(self, name: str, t):
        if isinstance(t, tuple) and t[0] == "lq":
            _, c, sc, o, bs, bits, lo, cols = t
            q = QB(c, sc, o, bs, bits, lo, cols)
            if (self.device.type == "cuda" or os.environ.get("LAUNCH_KEEP4")) and not self.adapter:
                return q.to(self.device)  # stays compact on the GPU
            return self._place(name, q.deq(torch.float32))
        if isinstance(t, tuple):  # 4-bit: keep it packed on the GPU when the rows line up with the blocks, else expand
            _, p, qmap, absmax, bs, shape = t
            if (self.device.type == "cuda" or os.environ.get("LAUNCH_KEEP4")) and not self.adapter and len(shape) == 2 and shape[1] % bs == 0:
                rows, cols = shape
                return QW4(p.view(rows, cols // 2), qmap, absmax.view(rows, cols // bs), bs).to(self.device)
            t = unpack4(t)
        return self._place(name, t)

    def _place(self, name: str, t: torch.Tensor):
        """Move one tensor to the device: 8-bit for big weight matrices when int8 is on, else the model dtype."""
        if self.adapter:
            t = self.adapter.apply(name, t)
        if self.quant and t.ndim == 2 and t.numel() >= int(os.environ.get("LAUNCH_QUANT_MIN", 2**18)) and name.endswith(".weight") and "norm" not in name:
            if self.quant == "int4":
                q = QW4.quantize(t, self.device)
                if q is not None:
                    return q
            return QW.quantize(t).to(self.device)
        return t.to(dtype=self.dtype).to(self.device)

    def _normalise_names(self):
        """Map every supported layout onto one naming scheme (Llama's), splitting fused tensors."""
        c, w = self.cfg, self.w
        for k in list(w):  # some checkpoints prefix with "transformer." or "model.language_model."
            for pre in ("model.language_model.", "language_model.model."):
                if k.startswith(pre):
                    w["model." + k[len(pre):]] = w.pop(k)
        for i in range(c.layers):
            p = f"model.layers.{i}."
            qkv = w.pop(p + "self_attn.qkv_proj.weight", None)  # Phi-3
            if qkv is not None:
                q, kv = c.heads * c.head_dim, c.kv_heads * c.head_dim
                w[p + "self_attn.q_proj.weight"], w[p + "self_attn.k_proj.weight"], w[p + "self_attn.v_proj.weight"] = qkv.split([q, kv, kv])
            gu = w.pop(p + "mlp.gate_up_proj.weight", None)  # Phi-3
            if gu is not None:
                w[p + "mlp.gate_proj.weight"], w[p + "mlp.up_proj.weight"] = gu.chunk(2, dim=0)
            for a, b in (("mlp.c_fc.", "mlp.up_proj."), ("mlp.c_proj.", "mlp.down_proj.")):  # StarCoder2
                for s in ("weight", "bias"):
                    if p + a + s in w:
                        w[p + b + s] = w.pop(p + a + s)
            # Mixtral: block_sparse_moe.{gate, experts.N.w1/w2/w3}
            if p + "block_sparse_moe.gate.weight" in w:
                w[p + "mlp.gate.weight"] = w.pop(p + "block_sparse_moe.gate.weight")
                for e in range(c.experts):
                    for a, b in (("w1", "gate_proj"), ("w3", "up_proj"), ("w2", "down_proj")):
                        w[f"{p}mlp.experts.{e}.{b}.weight"] = w.pop(f"{p}block_sparse_moe.experts.{e}.{a}.weight")
            # experts stored fused as 3-D tensors (newer saves): split per expert
            fused = w.pop(p + "mlp.experts.gate_up_proj", None)
            if fused is not None:
                down = w.pop(p + "mlp.experts.down_proj")
                for e in range(fused.shape[0]):
                    g, u = fused[e].chunk(2, dim=-1 if fused.shape[-1] == 2 * c.moe_inter else 0)
                    t = fused.shape[-1] == 2 * c.moe_inter  # [hidden, 2*inter] → transpose
                    w[f"{p}mlp.experts.{e}.gate_proj.weight"] = g.T.contiguous() if t else g
                    w[f"{p}mlp.experts.{e}.up_proj.weight"] = u.T.contiguous() if t else u
                    d = down[e]
                    w[f"{p}mlp.experts.{e}.down_proj.weight"] = d.T.contiguous() if d.shape[0] == c.moe_inter else d

    # ---- the recurrent state of a hybrid model's linear-attention layers ----
    def reset_state(self):
        if self.hybrid:
            self.conv_state.zero_()
            self.rec_state.zero_()
            self.state_pos = 0

    def snapshot(self):
        """Keep the state at the current position (on the CPU), to resume a later request from here."""
        if not self.hybrid or self.state_pos <= 0:
            return
        self.snaps[self.state_pos] = (self.conv_state.to("cpu", copy=True), self.rec_state.to("cpu", copy=True))
        while len(self.snaps) > 8:
            self.snaps.pop(next(iter(self.snaps)))

    def rewind(self, pos: int) -> int:
        """Make the state valid at a position <= pos (the shared prefix with the next request) and return it.
        Attention layers need nothing: their cache is indexed by position."""
        if not self.hybrid:
            return pos
        for p in [p for p in self.snaps if p > pos]:  # built from tokens that are no longer the prefix
            del self.snaps[p]
        if self.state_pos == pos:
            return pos
        best = max(self.snaps, default=0)
        if best <= 0:
            self.reset_state()
            return 0
        conv, rec = self.snaps[best]
        self.conv_state.copy_(conv)
        self.rec_state.copy_(rec)
        self.state_pos = best
        return best

    def _linear_attn(self, h, i, p):
        """Qwen3.5's Gated DeltaNet: projections → short causal conv (with its state) → gated delta rule → gated norm."""
        c, w = self.cfg, self.w
        j, n = self.lin_slot[i], h.shape[1]
        hk, hv, dk, dv = c.lin_k_heads, c.lin_v_heads, c.lin_k_dim, c.lin_v_dim
        qkv = lin(h, w[p + "linear_attn.in_proj_qkv.weight"])[0]  # [n, conv_dim]
        z = lin(h, w[p + "linear_attn.in_proj_z.weight"])[0]
        b = lin(h, w[p + "linear_attn.in_proj_b.weight"])[0].float()
        a = lin(h, w[p + "linear_attn.in_proj_a.weight"])[0].float()
        xs = torch.cat((self.conv_state[j], qkv.T.to(self.conv_state.dtype)), dim=-1)  # [conv_dim, k-1+n]
        self.conv_state[j] = xs[:, xs.shape[1] - (c.lin_conv - 1):]
        cw = w[p + "linear_attn.conv1d.weight"]
        cw = cw.view(cw.shape[0], 1, -1)
        y = F.silu(F.conv1d(xs.unsqueeze(0).to(cw.dtype), cw, groups=cw.shape[0]))[0].T.float()  # [n, conv_dim]
        q, k, v = y.split([hk * dk, hk * dk, hv * dv], dim=-1)
        q, k, v = q.view(n, hk, dk), k.view(n, hk, dk), v.view(n, hv, dv)
        if hv != hk:
            q, k = q.repeat_interleave(hv // hk, dim=1), k.repeat_interleave(hv // hk, dim=1)
        q = q * torch.rsqrt((q * q).sum(-1, keepdim=True) + 1e-6) * dk ** -0.5
        k = k * torch.rsqrt((k * k).sum(-1, keepdim=True) + 1e-6)
        beta = torch.sigmoid(b)
        g = -w[p + "linear_attn.A_log"].float().exp() * F.softplus(a + w[p + "linear_attn.dt_bias"].float())
        q, k, v, g, beta = (t.transpose(0, 1).contiguous() for t in (q, k, v, g, beta))  # heads first
        run = delta_rule_steps if n <= 4 else delta_rule_chunked
        out, self.rec_state[j] = run(q, k, v, g, beta, self.rec_state[j])
        out = out.transpose(0, 1)  # [n, hv, dv]
        out = out * torch.rsqrt(out.pow(2).mean(-1, keepdim=True) + c.eps)
        out = (out.to(self.dtype) * w[p + "linear_attn.norm.weight"]).float() * F.silu(z.view(n, hv, dv).float())
        return lin(out.reshape(1, n, hv * dv).to(self.dtype), w[p + "linear_attn.out_proj.weight"])

    def _mlp(self, h, p):
        w = self.w
        up = lin(h, w[p + "up_proj.weight"], w.get(p + "up_proj.bias"))
        mid = self.act(lin(h, w[p + "gate_proj.weight"])) * up if self.cfg.gated else self.act(up)
        return lin(mid, w[p + "down_proj.weight"], w.get(p + "down_proj.bias"))

    def _moe(self, h, p):
        c, w = self.cfg, self.w
        flat = h.reshape(-1, h.shape[-1])
        probs = torch.softmax(lin(flat, w[p + "gate.weight"]).float(), dim=-1)
        topw, topi = probs.topk(c.top_k, dim=-1)
        if c.norm_topk:
            topw = topw / topw.sum(-1, keepdim=True)
        out = torch.zeros_like(flat)
        for e in topi.unique().tolist():
            rows, slot = (topi == e).nonzero(as_tuple=True)
            y = self._mlp(flat[rows], f"{p}experts.{e}.")
            out.index_add_(0, rows, (y * topw[rows, slot, None].to(y.dtype)))
        if c.shared_expert:
            s = self._mlp(flat, p + "shared_expert.")
            out = out + torch.sigmoid(lin(flat, w[p + "shared_expert_gate.weight"])) * s
        return out.view_as(h)

    @torch.inference_mode()
    def forward(self, ids: list[int], start: int) -> torch.Tensor:
        """Run tokens `ids` at positions start..start+n-1, filling the cache. Returns logits of the last token."""
        c, w = self.cfg, self.w
        n = len(ids)
        if start + n > self.max_ctx:
            raise ValueError(f"Context is full ({self.max_ctx} tokens).")
        if self.hybrid:
            if start == 0:
                self.reset_state()
            elif start != self.state_pos:
                raise RuntimeError(f"The model's state is at token {self.state_pos}, not {start}.")
        emb, idx = w["model.embed_tokens.weight"], torch.tensor(ids, device=self.device)
        x = (emb.rows(idx, self.dtype) if isinstance(emb, (QW, QW4, QB)) else emb[idx]).unsqueeze(0)  # [1, n, hidden]
        if c.embed_scale != 1.0:
            x = x * torch.tensor(c.embed_scale, dtype=x.dtype)
        norm, eps = self.norm, c.eps
        rep = c.heads // c.kv_heads
        scale = c.query_scale or c.head_dim ** -0.5
        qi = torch.arange(start, start + n, device=self.device).unsqueeze(1)
        kj = torch.arange(start + n, device=self.device).unsqueeze(0)
        causal = kj <= qi
        local_mask = (causal & (qi - kj < c.sliding_window)) if c.sliding_window else causal
        use_long = self.longrope and start + n > self.long_from
        for i in range(c.layers):
            p = f"model.layers.{i}."
            local = bool(c.sliding and c.sliding[i])
            cos, sin = (self.cos_l, self.sin_l) if local else ((self.cos_long, self.sin_long) if use_long else (self.cos, self.sin))
            cos, sin = cos[start:start + n], sin[start:start + n]
            h = x if c.norm_style == "post" else norm(x, w[p + "input_layernorm.weight"], w.get(p + "input_layernorm.bias"), eps)
            if self.hybrid and c.linear[i]:
                x = x + self._linear_attn(h, i, p)
                h = norm(x, w[p + "post_attention_layernorm.weight"], None, eps)
                x = x + self._mlp(h, p + "mlp.")
                continue
            q = lin(h, w[p + "self_attn.q_proj.weight"], w.get(p + "self_attn.q_proj.bias"))
            gate = None
            if c.attn_gate:  # q_proj gives each head's query followed by its output gate
                qg = q.view(1, n, c.heads, 2 * c.head_dim)
                q, gate = qg[..., :c.head_dim].reshape(1, n, -1), qg[..., c.head_dim:].reshape(1, n, -1)
            k = lin(h, w[p + "self_attn.k_proj.weight"], w.get(p + "self_attn.k_proj.bias"))
            v = lin(h, w[p + "self_attn.v_proj.weight"], w.get(p + "self_attn.v_proj.bias"))
            if c.qk_norm == "full":
                q = norm(q, w[p + "self_attn.q_norm.weight"], None, eps)
                k = norm(k, w[p + "self_attn.k_norm.weight"], None, eps)
            q = q.view(1, n, c.heads, c.head_dim).transpose(1, 2)
            k = k.view(1, n, c.kv_heads, c.head_dim).transpose(1, 2)
            v = v.view(1, n, c.kv_heads, c.head_dim).transpose(1, 2)
            if c.qk_norm == "head":
                q = norm(q, w[p + "self_attn.q_norm.weight"], None, eps)
                k = norm(k, w[p + "self_attn.k_norm.weight"], None, eps)
            if not (c.no_rope and c.no_rope[i]):
                rd = c.rot_dim or c.head_dim
                q, k = apply_rope(q, cos[:, :rd], sin[:, :rd]), apply_rope(k, cos[:, :rd], sin[:, :rd])
            ci = self.kv_slot[i]
            self.k_cache[ci, :, :, start:start + n] = k
            self.v_cache[ci, :, :, start:start + n] = v
            kk = self.k_cache[ci, :, :, :start + n]
            vv = self.v_cache[ci, :, :, :start + n]
            if rep > 1:
                kk = kk.repeat_interleave(rep, dim=1)
                vv = vv.repeat_interleave(rep, dim=1)
            mask = local_mask if local else causal
            if c.attn_softcap:
                scores = torch.matmul(q.float(), kk.float().transpose(-1, -2)) * scale
                scores = torch.tanh(scores / c.attn_softcap) * c.attn_softcap
                attn = torch.matmul(torch.softmax(scores.masked_fill(~mask, float("-inf")), dim=-1), vv.float()).to(self.dtype)
            else:
                attn = F.scaled_dot_product_attention(q, kk, vv, attn_mask=mask, scale=scale)
            attn = attn.transpose(1, 2).reshape(1, n, c.heads * c.head_dim)
            if gate is not None:
                attn = attn * torch.sigmoid(gate)
            o = lin(attn, w[p + "self_attn.o_proj.weight"], w.get(p + "self_attn.o_proj.bias"))
            if c.norm_style == "sandwich" or c.norm_style == "post":
                o = norm(o, w[p + "post_attention_layernorm.weight"], None, eps)
            x = x + o * c.residual_scale if c.residual_scale != 1.0 else x + o
            if c.norm_style == "sandwich":
                h = norm(x, w[p + "pre_feedforward_layernorm.weight"], None, eps)
            elif c.norm_style == "post":
                h = x
            else:
                h = norm(x, w[p + "post_attention_layernorm.weight"], w.get(p + "post_attention_layernorm.bias"), eps)
            m = self._moe(h, p + "mlp.") if c.moe_layers and c.moe_layers[i] else self._mlp(h, p + "mlp.")
            if c.norm_style in ("sandwich", "post"):
                m = norm(m, w[p + "post_feedforward_layernorm.weight"], None, eps)
            x = x + m * c.residual_scale if c.residual_scale != 1.0 else x + m
        if self.hybrid:
            self.state_pos = start + n
        x = norm(x[:, -1:], w["model.norm.weight"], w.get("model.norm.bias"), eps)
        logits = lin(x, w["lm_head.weight"], w.get("lm_head.bias"))[0, -1].float()
        if c.logits_div != 1.0:
            logits = logits / c.logits_div
        if c.final_softcap:
            logits = torch.tanh(logits / c.final_softcap) * c.final_softcap
        return logits

    @torch.inference_mode()
    def full_logits(self, ids: list[int]) -> torch.Tensor:
        """Logits for every position (used by tests to compare against a reference)."""
        out = []
        self.cached = []
        for pos in range(len(ids)):
            out.append(self.forward([ids[pos]], pos))
        return torch.stack(out)


@dataclass
class SampleParams:
    max_tokens: int = 1024
    temperature: float = 0.7
    top_p: float = 0.95
    top_k: int = 50
    stop: list[str] = field(default_factory=list)


def sample(logits: torch.Tensor, p: SampleParams, gen: torch.Generator | None = None) -> int:
    if p.temperature <= 0:
        return int(logits.argmax())
    logits = logits / p.temperature
    if p.top_k and p.top_k > 0:
        kth = torch.topk(logits, min(p.top_k, logits.shape[-1])).values[-1]
        logits = logits.masked_fill(logits < kth, float("-inf"))
    probs = torch.softmax(logits, dim=-1)
    if p.top_p < 1.0:
        sp, si = torch.sort(probs, descending=True)
        cum = sp.cumsum(-1)
        sp[(cum - sp) > p.top_p] = 0
        probs = torch.zeros_like(probs).scatter(0, si, sp)
        probs = probs / probs.sum()
    return int(torch.multinomial(probs, 1, generator=gen))


class Engine:
    """Model + tokenizer + a generation loop that streams text. One request at a time."""

    def __init__(self, path: str | Path, device: str | None = None, max_ctx: int = 8192, name: str | None = None):
        self.path = Path(path)
        self.name = name or self.path.name
        if is_adapter(self.path) and not (self.path / "tokenizer.json").exists():
            self.path = adapter_base(self.path)  # adapters without their own tokenizer use the base model's
        if not (self.path / "tokenizer.json").exists():
            raise FileNotFoundError("This model has no tokenizer.json (only an older tokenizer format). Try a newer upload of it — "
                                    "most models on Hugging Face include tokenizer.json.")
        self.model = Model(self.path, device, max_ctx)
        self.tokenizer = Tokenizer.from_file(str(self.path / "tokenizer.json"))
        self.lock = threading.Lock()
        tc = self.path / "tokenizer_config.json"
        self.tok_config = json.loads(tc.read_text()) if tc.exists() else {}
        self.stop_ids = set(self.model.cfg.eos_ids)
        for t in ("<|im_end|>", "<|eot_id|>", "<|end_of_text|>", "</s>", "<|endoftext|>", "<end_of_turn>", "<|end|>", "<|eom_id|>"):
            i = self.tokenizer.token_to_id(t)
            if i is not None:
                self.stop_ids.add(i)
        # Tokens that start a chat turn (where a hybrid model saves its state before the reply).
        self.turn_ids = {i for i in (self.tokenizer.token_to_id(t) for t in ("<|im_start|>", "<start_of_turn>", "<|start_header_id|>", "<|assistant|>")) if i is not None}

    def encode(self, text: str) -> list[int]:
        return self.tokenizer.encode(text, add_special_tokens=False).ids

    def generate(self, prompt_ids: list[int], params: SampleParams, cancel: threading.Event | None = None) -> Iterator[dict]:
        """Yields {"text": delta} while generating, then {"done": True, "finish": "stop"|"length", "prompt_tokens", "completion_tokens"}."""
        with self.lock:
            m = self.model
            if len(prompt_ids) >= m.max_ctx:
                raise ValueError(f"The prompt is {len(prompt_ids)} tokens; this model is loaded with a {m.max_ctx}-token context.")
            # Reuse the cached prefix shared with the previous request (chat turns grow at the end).
            common = 0
            for a, b in zip(m.cached, prompt_ids):
                if a != b:
                    break
                common += 1
            common = min(common, len(prompt_ids) - 1)
            logits = None
            chunk = 512
            # A hybrid model can't step back through its state, so it saves it at the points the next request will most
            # likely share: where the reply's turn begins (the next prompt re-renders the reply, so it differs from there
            # on), one token short of the end (a retry), the end, and every 2048 tokens.
            marks = set()
            if m.hybrid:
                turn = [i for i, t in enumerate(prompt_ids) if t in self.turn_ids]
                marks = {x for x in (turn[-1] if turn else 0, len(prompt_ids) - 1, len(prompt_ids)) if x > 0}
            try:
                pos = m.rewind(common)  # a hybrid model resumes from its last saved state within the shared prefix
                while pos < len(prompt_ids):
                    end = min([x for x in marks if x > pos] + [len(prompt_ids)])
                    part = prompt_ids[pos:min(pos + chunk, end)]
                    logits = m.forward(part, pos)
                    pos += len(part)
                    if m.hybrid and (pos in marks or pos % 2048 == 0):
                        m.snapshot()
            except Exception:
                m.cached = []  # the cache and state are only partly filled: the next request starts over
                raise
            m.cached = list(prompt_ids)
            out: list[int] = []
            emitted = ""
            finish = "length"
            budget = min(params.max_tokens, m.max_ctx - len(prompt_ids))
            for _ in range(max(0, budget)):
                if cancel is not None and cancel.is_set():
                    finish = "stop"
                    break
                tok = sample(logits, params)
                if tok in self.stop_ids:
                    finish = "stop"
                    break
                out.append(tok)
                text = self.tokenizer.decode(out, skip_special_tokens=False)
                if text.endswith("�"):  # incomplete multi-byte character: wait for the next token
                    logits = m.forward([tok], len(m.cached))
                    m.cached.append(tok)
                    continue
                delta = text[len(emitted):]
                hit = next((s for s in params.stop if s and s in text), None)
                if hit:
                    cut = text.index(hit)
                    if cut > len(emitted):
                        yield {"text": text[len(emitted):cut]}
                    finish = "stop"
                    break
                if delta:
                    yield {"text": delta}
                    emitted = text
                logits = m.forward([tok], len(m.cached))
                m.cached.append(tok)
            yield {"done": True, "finish": finish, "prompt_tokens": len(prompt_ids), "completion_tokens": len(out)}
