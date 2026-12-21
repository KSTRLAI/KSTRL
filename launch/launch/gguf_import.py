"""Import GGUF models (llama.cpp's format) into Command Server's own model folders.

One-time conversion: reads the GGUF (also split -0000N-of-0000M files), rebuilds config.json, tokenizer.json and the
chat template from its metadata, undoes llama.cpp's layout changes (Q/K rotary permutation for Llama-family models,
Gemma's +1 norm weights, merged expert tensors), and writes safetensors the Command engine loads:
  4-bit-ish types (Q2_K … Q4_K, Q4_0/1, IQ*) → packed 4-bit (bitsandbytes NF4 layout, kept 4-bit on the GPU)
  5/6/8-bit and float types                   → bf16 (Command Server switches to 8-bit weights itself if VRAM is short)
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

import numpy as np
import torch

ARCH = {"llama": "llama", "mistral": "mistral", "qwen2": "qwen2", "qwen3": "qwen3", "qwen2moe": "qwen2_moe", "qwen3moe": "qwen3_moe",
        "gemma": "gemma", "gemma2": "gemma2", "gemma3": "gemma3_text", "phi3": "phi3", "granite": "granite", "olmo2": "olmo2",
        "starcoder2": "starcoder2", "smollm3": "smollm3", "seed_oss": "seed_oss", "arcee": "arcee"}
PERMUTED = {"llama", "mistral", "granite", "smollm3", "arcee"}  # llama.cpp re-orders Q/K rows for these (its rotary layout)
FOUR_BIT = {"Q2_K", "Q3_K", "Q4_0", "Q4_1", "Q4_K", "IQ1_S", "IQ1_M", "IQ2_XXS", "IQ2_XS", "IQ2_S", "IQ3_XXS", "IQ3_S", "IQ4_NL", "IQ4_XS", "TQ1_0", "TQ2_0"}
NF4 = torch.tensor([-1.0, -0.6961928009986877, -0.5250730514526367, -0.39491748809814453, -0.28444138169288635, -0.18477343022823334,
                    -0.09105003625154495, 0.0, 0.07958029955625534, 0.16093020141124725, 0.24611230194568634, 0.33791524171829224,
                    0.44070982933044434, 0.5626170039176941, 0.7229568362236023, 1.0])
BLOCK = 64

# llama.cpp pre-tokenizer names → split regex (byte-level BPE models)
RX_LLAMA3 = r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+"
RX_QWEN2 = r"(?i:'s|'t|'re|'ve|'m|'ll|'d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+"
RX_GPT2 = r"'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+"
RX_DIGITS = r"\p{N}| ?\p{L}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+"
PRE = {"llama-bpe": RX_LLAMA3, "llama3": RX_LLAMA3, "dbrx": RX_LLAMA3, "smaug-bpe": RX_LLAMA3, "falcon3": RX_LLAMA3, "exaone": RX_LLAMA3,
       "pixtral": RX_LLAMA3, "olmo": RX_GPT2, "gpt-2": RX_GPT2, "gpt2": RX_GPT2, "default": RX_GPT2, "qwen2": RX_QWEN2,
       "deepseek-r1-qwen": RX_QWEN2, "qwen35": RX_QWEN2, "refact": RX_DIGITS, "starcoder": RX_DIGITS, "smollm": RX_DIGITS,
       "granite-docling": RX_LLAMA3, "seed-coder": RX_QWEN2}


def say(msg, progress=False):
    print(msg, end="\r" if progress else "\n", flush=True)


class Meta:
    def __init__(self, reader):
        self.f = reader.fields

    def get(self, key, default=None):
        f = self.f.get(key)
        if f is None or not f.data:
            return default
        t = f.types[0].name if f.types else ""
        if t == "ARRAY":
            sub = f.types[1].name if len(f.types) > 1 else ""
            if sub == "STRING":
                return [bytes(f.parts[i]).decode("utf-8", "replace") for i in f.data]
            return [f.parts[i].tolist()[0] if hasattr(f.parts[i], "tolist") and len(f.parts[i]) == 1 else f.parts[i].tolist() for i in f.data]
        if t == "STRING":
            return bytes(f.parts[f.data[0]]).decode("utf-8", "replace")
        v = f.parts[f.data[0]]
        v = v.tolist()
        return v[0] if isinstance(v, list) and len(v) == 1 else v


def readers(path: Path):
    from gguf import GGUFReader
    m = re.match(r"(.*)-(\d{5})-of-(\d{5})\.gguf$", path.name)
    if not m:
        return [GGUFReader(str(path))]
    parts = sorted(path.parent.glob(f"{m.group(1)}-*-of-{m.group(3)}.gguf"))
    if len(parts) != int(m.group(3)):
        raise RuntimeError(f"This GGUF is split into {int(m.group(3))} files but only {len(parts)} are here.")
    return [GGUFReader(str(p)) for p in parts]


def dequant(t) -> torch.Tensor:
    from gguf import quants
    a = quants.dequantize(t.data, t.tensor_type)
    shape = [int(x) for x in reversed(t.shape.tolist())]  # GGUF lists dims fastest-first
    return torch.from_numpy(np.ascontiguousarray(a, dtype=np.float32)).reshape(shape)


def to_nf4(w: torch.Tensor, name: str) -> dict:
    """Fallback for GGUF types without an exact layout (IQ*, TQ*): bitsandbytes-NF4, one float scale per 64 values."""
    flat = w.reshape(-1).float()
    n = flat.numel()
    blocks = torch.nn.functional.pad(flat, (0, (-n) % BLOCK)).view(-1, BLOCK)
    absmax = blocks.abs().amax(1).clamp(min=1e-12)
    mid = (NF4[1:] + NF4[:-1]) / 2
    idx = torch.empty(blocks.shape, dtype=torch.uint8)
    step = 1 << 20
    for i in range(0, blocks.shape[0], step):
        idx[i:i + step] = torch.bucketize(blocks[i:i + step] / absmax[i:i + step, None], mid).to(torch.uint8)
    idx = idx.view(-1)[:n + (n % 2)]
    if idx.numel() % 2:
        idx = torch.cat([idx, torch.zeros(1, dtype=torch.uint8)])
    packed = ((idx[0::2] << 4) | idx[1::2]).contiguous().view(-1, 1)
    qs = json.dumps({"quant_type": "nf4", "blocksize": BLOCK, "dtype": "bfloat16", "shape": list(w.shape)}).encode()
    return {name: packed, name + ".absmax": absmax.float(), name + ".quant_map": NF4.clone(),
            name + ".quant_state.bitsandbytes__nf4": torch.tensor(list(qs), dtype=torch.uint8)}


# ---- exact GGUF layouts: integer codes + a scale (and offset) per block, element order identical to gguf.quants ----
def _f16(a):
    return a.view(np.float16).astype(np.float32)


def decompose(t):
    """GGUF tensor → (codes [.., cols] int, scale [.., cols/bs], offset or None, bs, bits). None if no exact layout."""
    from gguf import quants
    name = t.tensor_type.name
    shape = [int(x) for x in reversed(t.shape.tolist())]
    cols = shape[-1]
    raw = np.ascontiguousarray(t.data).view(np.uint8)
    if name in ("Q8_0", "Q4_0", "Q4_1", "Q5_0", "Q5_1"):
        bs = 32
    elif name in ("Q4_K", "Q5_K", "Q6_K"):
        bs = 256
    else:
        return None
    if cols % bs:
        return None
    tsz = {"Q8_0": 34, "Q4_0": 18, "Q4_1": 20, "Q5_0": 22, "Q5_1": 24, "Q4_K": 144, "Q5_K": 176, "Q6_K": 210}[name]
    blocks = raw.reshape(-1, tsz)
    n = blocks.shape[0]
    off = None
    if name == "Q8_0":
        d, qs = np.hsplit(blocks, [2])
        codes, scale, sub = qs.view(np.int8).astype(np.int16), _f16(d), 32
    elif name in ("Q4_0", "Q4_1"):
        d, rest = np.hsplit(blocks, [2])
        if name == "Q4_1":
            m, rest = np.hsplit(rest, [2])
            off = _f16(m)
        q = ((rest.reshape(n, -1, 1, 16) >> np.array([0, 4], dtype=np.uint8).reshape(1, 1, 2, 1)) & 0x0F).reshape(n, -1)
        codes, scale, sub = q.astype(np.int16) - (8 if name == "Q4_0" else 0), _f16(d), 32
    elif name in ("Q5_0", "Q5_1"):
        d, rest = np.hsplit(blocks, [2])
        if name == "Q5_1":
            m, rest = np.hsplit(rest, [2])
            off = _f16(m)
        qh, qs = np.hsplit(rest, [4])
        qh = (qh.copy().view(np.uint32).reshape(n, 1) >> np.arange(32, dtype=np.uint32).reshape(1, 32)) & 1
        ql = ((qs.reshape(n, -1, 1, 16) >> np.array([0, 4], dtype=np.uint8).reshape(1, 1, 2, 1)) & 0x0F).reshape(n, -1)
        q = (ql | (qh.astype(np.uint8) << 4)).astype(np.int16)
        codes, scale, sub = q - (16 if name == "Q5_0" else 0), _f16(d), 32
    elif name in ("Q4_K", "Q5_K"):
        d, rest = np.hsplit(blocks, [2])
        dmin, rest = np.hsplit(rest, [2])
        sc_raw, rest = np.hsplit(rest, [12])
        sc, mn = quants.Q4_K.get_scale_min(sc_raw)
        scale = (_f16(d) * sc.astype(np.float32)).reshape(n, 8)
        off = -(_f16(dmin) * mn.astype(np.float32)).reshape(n, 8)
        if name == "Q4_K":
            q = ((rest.reshape(n, -1, 1, 32) >> np.array([0, 4], dtype=np.uint8).reshape(1, 1, 2, 1)) & 0x0F).reshape(n, -1)
        else:
            qh, qs = np.hsplit(rest, [32])
            ql = ((qs.reshape(n, -1, 1, 32) >> np.array([0, 4], dtype=np.uint8).reshape(1, 1, 2, 1)) & 0x0F).reshape(n, -1, 32)
            qh = ((qh.reshape(n, -1, 1, 32) >> np.arange(8, dtype=np.uint8).reshape(1, 1, 8, 1)) & 1).reshape(n, -1, 32)
            q = (ql | (qh << 4)).reshape(n, -1)
        codes, sub = q.astype(np.int16), 32
    else:  # Q6_K
        ql, rest = np.hsplit(blocks, [128])
        qh, rest = np.hsplit(rest, [64])
        sc, d = np.hsplit(rest, [16])
        scale = (_f16(d) * sc.view(np.int8).astype(np.float32)).reshape(n, 16)
        ql = ((ql.reshape(n, -1, 1, 64) >> np.array([0, 4], dtype=np.uint8).reshape(1, 1, 2, 1)) & 0x0F).reshape(n, -1, 32)
        qh = ((qh.reshape(n, -1, 1, 32) >> np.array([0, 2, 4, 6], dtype=np.uint8).reshape(1, 1, 4, 1)) & 3).reshape(n, -1, 32)
        codes, sub = ((ql | (qh << 4)).astype(np.int16) - 32).reshape(n, -1), 16
    lead = shape[:-1]
    codes = codes.reshape(*lead, cols)
    scale = np.asarray(scale, dtype=np.float32).reshape(*lead, cols // sub)
    off = None if off is None else np.asarray(off, dtype=np.float32).reshape(*lead, cols // sub)
    bits = 4 if int(codes.max()) - int(codes.min()) <= 15 else 8  # 16 distinct levels fit in a nibble
    return codes, scale, off, sub, bits


def lq_parts(name: str, codes, scale, off, bs: int, bits: int) -> dict:
    """Command Server's quantized layout: codes (4-bit packed when they fit, else int8), float scale (+offset) per block."""
    c = torch.from_numpy(np.ascontiguousarray(codes))
    shape = list(c.shape)
    lo = int(c.min()) if bits == 4 else 0
    if bits == 4:
        u = (c - lo).to(torch.uint8).view(shape[0], -1)
        packed = ((u[:, 0::2] << 4) | u[:, 1::2]).contiguous()
    else:
        packed = c.to(torch.int8).contiguous()
    info = json.dumps({"bits": bits, "bs": bs, "shape": shape, "lo": lo}).encode()
    out = {name + ".lq_codes": packed, name + ".lq_scale": torch.from_numpy(np.ascontiguousarray(scale)),
           name + ".lq_info": torch.tensor(list(info), dtype=torch.uint8)}
    if off is not None:
        out[name + ".lq_offset"] = torch.from_numpy(np.ascontiguousarray(off))
    return out


def unpermute(w: torch.Tensor, n_head: int) -> torch.Tensor:
    """Undo llama.cpp's LlamaModel.permute (rows of Q/K re-ordered for its rotary implementation)."""
    return w.reshape(n_head, w.shape[0] // n_head // 2, 2, *w.shape[1:]).swapaxes(1, 2).reshape(w.shape)


LAYER = {
    "attn_norm": "input_layernorm", "attn_q": "self_attn.q_proj", "attn_k": "self_attn.k_proj", "attn_v": "self_attn.v_proj",
    "attn_output": "self_attn.o_proj", "attn_qkv": "self_attn.qkv_proj", "attn_q_norm": "self_attn.q_norm", "attn_k_norm": "self_attn.k_norm",
    "ffn_norm": "post_attention_layernorm", "post_attention_norm": "post_attention_layernorm", "post_ffw_norm": "post_feedforward_layernorm",
    "ffn_gate": "mlp.gate_proj", "ffn_up": "mlp.up_proj", "ffn_down": "mlp.down_proj", "ffn_gate_inp": "mlp.gate",
    "ffn_gate_shexp": "mlp.shared_expert.gate_proj", "ffn_up_shexp": "mlp.shared_expert.up_proj", "ffn_down_shexp": "mlp.shared_expert.down_proj",
    "ffn_gate_inp_shexp": "mlp.shared_expert_gate",
}


def hf_name(gname: str, arch: str) -> str | None:
    top = {"token_embd.weight": "model.embed_tokens.weight", "output_norm.weight": "model.norm.weight", "output_norm.bias": "model.norm.bias",
           "output.weight": "lm_head.weight", "output.bias": "lm_head.bias"}
    if gname in top:
        return top[gname]
    m = re.match(r"blk\.(\d+)\.(\w+)\.(weight|bias)$", gname)
    if not m:
        return None
    i, part, kind = m.groups()
    if arch in ("gemma2", "gemma3") and part == "ffn_norm":
        target = "pre_feedforward_layernorm"
    elif arch == "phi3" and part == "ffn_up":
        target = "mlp.gate_up_proj"  # Phi-3 keeps gate and up fused
    else:
        target = LAYER.get(part)
    if target is None:
        return None
    return f"model.layers.{i}.{target}.{kind}"


def build_config(m: Meta, arch: str, tensors: dict, n_vocab: int) -> dict:
    a = arch
    g = lambda k, d=None: m.get(f"{a}.{k}", d)  # noqa: E731
    first = lambda v: (max(v) if isinstance(v, list) else v)  # noqa: E731
    hidden, heads = int(g("embedding_length")), int(first(g("attention.head_count")))
    kv = int(first(g("attention.head_count_kv", heads)))
    head_dim = int(g("attention.key_length", hidden // heads))
    mt = ARCH[arch]
    experts = int(g("expert_count", 0) or 0)
    if arch == "llama" and experts:
        mt = "mixtral"
    c = {"model_type": mt, "architectures": ["LaunchFromGGUF"], "vocab_size": n_vocab, "hidden_size": hidden,
         "num_hidden_layers": int(g("block_count")), "num_attention_heads": heads, "num_key_value_heads": kv, "head_dim": head_dim,
         "intermediate_size": int(first(g("feed_forward_length", 4 * hidden))),
         "rms_norm_eps": float(g("attention.layer_norm_rms_epsilon", g("attention.layer_norm_epsilon", 1e-6))),
         "rope_theta": float(g("rope.freq_base", 10000.0)), "max_position_embeddings": int(g("context_length", 4096)),
         "tie_word_embeddings": "output.weight" not in tensors}
    if mt == "starcoder2":
        c["norm_epsilon"] = float(g("attention.layer_norm_epsilon", 1e-5))
    rd = g("rope.dimension_count")
    if rd and int(rd) != head_dim:
        c["partial_rotary_factor"] = int(rd) / head_dim
    st = g("rope.scaling.type")
    if st in ("linear", "yarn") and g("rope.scaling.factor"):
        c["rope_scaling"] = {"rope_type": st, "factor": float(g("rope.scaling.factor"))}
        if g("rope.scaling.original_context_length"):
            c["rope_scaling"]["original_max_position_embeddings"] = int(g("rope.scaling.original_context_length"))
    if "rope_freqs.weight" in tensors:  # Llama 3.x: the scaled frequencies are stored as a tensor
        c["rope_scaling"] = {"rope_type": "launch_freq_factors", "factors": dequant(tensors["rope_freqs.weight"]).reshape(-1).tolist()}
    if "rope_factors_long.weight" in tensors:  # Phi-3 LongRoPE
        c["rope_scaling"] = {"rope_type": "longrope", "long_factor": dequant(tensors["rope_factors_long.weight"]).reshape(-1).tolist(),
                             "short_factor": dequant(tensors["rope_factors_short.weight"]).reshape(-1).tolist()}
        c["original_max_position_embeddings"] = int(g("rope.scaling.original_context_length", 4096))
    sw = g("attention.sliding_window")
    if sw:
        c["sliding_window"] = int(sw)
    if mt in ("gemma2", "gemma3_text"):
        c["query_pre_attn_scalar"] = {4608: 144, 5376: 168}.get(hidden, head_dim)  # llama.cpp hard-codes these too
        if mt == "gemma2":
            c["attn_logit_softcapping"] = g("attn_logit_softcapping", 50.0)
            c["final_logit_softcapping"] = g("final_logit_softcapping", 30.0)
            c["sliding_window"] = int(sw or 4096)
        else:
            c["rope_local_base_freq"] = float(g("rope.freq_base_swa", 10000.0))
            c["sliding_window_pattern"] = int(g("attention.sliding_window_pattern", 6) or 6) if not isinstance(g("attention.sliding_window_pattern"), list) else 6
            pat = g("attention.sliding_window_pattern")
            if isinstance(pat, list):  # per-layer flags in newer files
                c["layer_types"] = ["sliding_attention" if x else "full_attention" for x in pat]
            if g("rope.scaling.factor") and st == "linear":
                c["rope_scaling"] = {"rope_type": "linear", "factor": float(g("rope.scaling.factor"))}
    if mt == "granite":
        c.update(embedding_multiplier=g("embedding_scale", 1.0), residual_multiplier=g("residual_scale", 1.0),
                 attention_multiplier=g("attention.scale", head_dim ** -0.5), logits_scaling=g("logit_scale", 1.0))
    if experts:
        c.update(num_experts=experts, num_local_experts=experts, num_experts_per_tok=int(g("expert_used_count", 2)),
                 moe_intermediate_size=int(g("expert_feed_forward_length", c["intermediate_size"])),
                 norm_topk_prob=mt != "qwen2_moe")
        if g("expert_shared_feed_forward_length"):
            c["shared_expert_intermediate_size"] = int(g("expert_shared_feed_forward_length"))
    if mt == "smollm3":
        nope = g("no_rope_layers") or g("rope.no_rope_layers")
        if nope:
            c["no_rope_layers"] = [int(x) for x in nope]
    return c


def build_tokenizer(m: Meta):
    """tokenizer.json + tokenizer_config.json from the GGUF's tokenizer metadata."""
    from tokenizers import AddedToken, Regex, Tokenizer, decoders, models, normalizers, pre_tokenizers
    kind = m.get("tokenizer.ggml.model", "gpt2")
    tokens = m.get("tokenizer.ggml.tokens") or []
    types = m.get("tokenizer.ggml.token_type") or [1] * len(tokens)
    vocab = {t: i for i, t in enumerate(tokens)}
    if kind == "gpt2":
        merges = [tuple(x.split(" ", 1)) for x in (m.get("tokenizer.ggml.merges") or [])]
        tok = Tokenizer(models.BPE(vocab=vocab, merges=merges, ignore_merges=False))
        rx = PRE.get(m.get("tokenizer.ggml.pre", "default"), RX_GPT2)
        tok.pre_tokenizer = pre_tokenizers.Sequence([pre_tokenizers.Split(Regex(rx), behavior="isolated"),
                                                     pre_tokenizers.ByteLevel(add_prefix_space=False, use_regex=False)])
        tok.decoder = decoders.ByteLevel()
    elif kind == "llama":  # SentencePiece BPE (Llama 2, Mistral, Gemma): rebuild merges from the scores, like transformers does
        scores = m.get("tokenizer.ggml.scores") or [0.0] * len(tokens)
        pieces = {t: s for t, s, ty in zip(tokens, scores, types) if ty in (1, 2, 6)}
        merges = []
        for piece, score in pieces.items():
            local = []
            for i in range(1, len(piece)):
                l, r = piece[:i], piece[i:]
                if l in vocab and r in vocab:
                    local.append((l, r, score))
            local.sort(key=lambda x: (vocab[x[0]], vocab[x[1]]))
            merges.extend(local)
        merges.sort(key=lambda x: x[2], reverse=True)
        unk_id = m.get("tokenizer.ggml.unknown_token_id")
        tok = Tokenizer(models.BPE(vocab=vocab, merges=[(l, r) for l, r, _ in merges], unk_token=tokens[unk_id] if unk_id is not None else None,
                                   fuse_unk=True, byte_fallback=True))
        prefix = m.get("tokenizer.ggml.add_space_prefix", True)
        tok.normalizer = normalizers.Sequence(([normalizers.Prepend("▁")] if prefix else []) + [normalizers.Replace(" ", "▁")])
        tok.decoder = decoders.Sequence([decoders.Replace("▁", " "), decoders.ByteFallback(), decoders.Fuse()]
                                        + ([decoders.Strip(" ", 1, 0)] if prefix else []))
    else:
        raise RuntimeError(f"This GGUF uses a '{kind}' tokenizer, which Command Server can't rebuild yet.")
    special = [AddedToken(t, special=True, normalized=False) for t, ty in zip(tokens, types) if ty == 3 and t]
    user = [AddedToken(t, special=False, normalized=False) for t, ty in zip(tokens, types) if ty == 4 and t]
    if special:
        tok.add_special_tokens(special)
    if user:
        tok.add_tokens(user)
    name = lambda k: tokens[m.get(k)] if m.get(k) is not None and m.get(k) < len(tokens) else None  # noqa: E731
    tc = {"bos_token": name("tokenizer.ggml.bos_token_id"), "eos_token": name("tokenizer.ggml.eos_token_id"),
          "chat_template": m.get("tokenizer.chat_template"), "add_bos_token": bool(m.get("tokenizer.ggml.add_bos_token", False))}
    return tok, tc, len(tokens)


def convert(src: Path, out: Path):
    from safetensors.torch import save_file
    rs = readers(Path(src))
    m = Meta(rs[0])
    garch = m.get("general.architecture", "?")
    if garch not in ARCH:
        raise RuntimeError(f"This GGUF is a '{garch}' model, which the Command engine can't run yet.")
    tensors = {t.name: t for r in rs for t in r.tensors}
    say(f"Importing {Path(src).name}: {garch}, {len(tensors)} tensors…")
    tok, tc, n_vocab = build_tokenizer(m)
    cfg = build_config(m, garch, tensors, n_vocab)
    heads, kv = cfg["num_attention_heads"], cfg["num_key_value_heads"]
    out.mkdir(parents=True, exist_ok=True)
    gemma = garch.startswith("gemma")
    any4 = anylq = False
    shard, shard_bytes, n_shard = {}, 0, 0
    names = [n for n in tensors if hf_name(n, garch) or re.search(r"\.ffn_(gate|up|down)_exps\.weight$", n)]

    def flush():
        nonlocal shard, shard_bytes, n_shard
        if shard:
            n_shard += 1
            save_file(shard, str(out / f"model-{n_shard:05d}.safetensors"))
            shard, shard_bytes = {}, 0

    def put(name, w, qtype, dec=None):
        nonlocal shard_bytes, any4, anylq
        if dec is not None:  # exact GGUF codes + block scales
            parts = lq_parts(name, *dec)
            anylq = True
        elif qtype in FOUR_BIT and w.ndim == 2 and w.numel() >= 4096 and not name.endswith(("norm.weight", ".bias")):
            parts = to_nf4(w, name)
            any4 = True
        else:  # float tensors keep their precision; 5/6/8-bit quants are stored as bf16
            keep = {"F32": torch.float32, "F16": torch.float16, "BF16": torch.bfloat16}.get(qtype, torch.bfloat16)
            parts = {name: w.to(keep) if w.ndim >= 2 else w.float()}
        for k, v in parts.items():
            shard[k] = v.contiguous()
            shard_bytes += v.numel() * v.element_size()
        if shard_bytes > 2 << 30:
            flush()

    for i, gname in enumerate(names):
        t = tensors[gname]
        qtype = t.tensor_type.name
        name0 = hf_name(gname, garch) or ""
        dec = decompose(t) if t.tensor_type.name not in ("F32", "F16", "BF16") and len(t.shape) >= 2 and not name0.endswith(("norm.weight", "mlp.gate.weight", "shared_expert_gate.weight")) else None
        mexp = re.match(r"blk\.(\d+)\.ffn_(gate|up|down)_exps\.weight$", gname)
        if dec is not None:
            codes, sc, off, bs, bits = dec
            qc_, qs_ = torch.from_numpy(codes), torch.from_numpy(sc)
            qo_ = None if off is None else torch.from_numpy(off)
            if mexp:
                layer, which = mexp.groups()
                for e in range(qc_.shape[0]):
                    put(f"model.layers.{layer}.mlp.experts.{e}.{which}_proj.weight", None, qtype,
                        (qc_[e].numpy(), qs_[e].numpy(), None if qo_ is None else qo_[e].numpy(), bs, bits))
            else:
                if garch in PERMUTED and name0.endswith("self_attn.q_proj.weight"):
                    qc_, qs_, qo_ = unpermute(qc_, heads), unpermute(qs_, heads), None if qo_ is None else unpermute(qo_, heads)
                elif garch in PERMUTED and name0.endswith("self_attn.k_proj.weight"):
                    qc_, qs_, qo_ = unpermute(qc_, kv), unpermute(qs_, kv), None if qo_ is None else unpermute(qo_, kv)
                put(name0, None, qtype, (qc_.numpy(), qs_.numpy(), None if qo_ is None else qo_.numpy(), bs, bits))
            say(f"Converting {(i + 1) * 100 // len(names)}% · {gname}", True)
            continue
        w = dequant(t)
        if mexp:  # merged experts [n_expert, rows, cols] → one matrix per expert
            layer, which = mexp.groups()
            for e in range(w.shape[0]):
                put(f"model.layers.{layer}.mlp.experts.{e}.{which}_proj.weight", w[e], qtype)
        else:
            name = hf_name(gname, garch)
            if gemma and gname.endswith("norm.weight"):
                w = w - 1.0  # llama.cpp stores Gemma norms as (1 + w)
            if garch in PERMUTED and name.endswith(("self_attn.q_proj.weight", "self_attn.q_proj.bias")):
                w = unpermute(w, heads)
            elif garch in PERMUTED and name.endswith(("self_attn.k_proj.weight", "self_attn.k_proj.bias")):
                w = unpermute(w, kv)
            if name.endswith("mlp.gate.weight") and w.ndim == 2 and w.shape[0] != cfg.get("num_experts", w.shape[0]):
                w = w.T
            if w.ndim == 1 and name.endswith("shared_expert_gate.weight"):
                w = w.view(1, -1)
            put(name, w, qtype)
        say(f"Converting {(i + 1) * 100 // len(names)}% · {gname}", True)
    flush()
    if any4 or anylq:  # quantized weights stay quantized: the GGUF's own codes ("launch"), NF4 for the rare IQ types
        cfg["quantization_config"] = {"quant_method": "launch", "gguf_types": sorted({t.tensor_type.name for t in tensors.values()})}
    (out / "config.json").write_text(json.dumps(cfg, indent=2))
    eos = [x for x in (m.get("tokenizer.ggml.eos_token_id"), m.get("tokenizer.ggml.eot_token_id"), m.get("tokenizer.ggml.eom_token_id")) if x is not None]
    (out / "generation_config.json").write_text(json.dumps({"eos_token_id": sorted(set(eos)) or None, "bos_token_id": m.get("tokenizer.ggml.bos_token_id")}))
    tok.save(str(out / "tokenizer.json"))
    (out / "tokenizer_config.json").write_text(json.dumps(tc, indent=2))
    (out / "launch_source.json").write_text(json.dumps({"gguf": Path(src).name, "architecture": garch,
                                                        "types": sorted({t.tensor_type.name for t in tensors.values()})}))
    say(f"Imported {Path(src).name} → {out.name} ({'quantized weights kept as in the GGUF' if (any4 or anylq) else 'full-precision weights'}).")
    return out


if __name__ == "__main__":
    convert(Path(sys.argv[1]), Path(sys.argv[2]))
