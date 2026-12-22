"""Kestrel engine vs the reference Qwen3.5 implementation (transformers), on a small random model.
Needs transformers 5.x with Qwen3.5 (pip install transformers); skipped otherwise.  python3 tests/test_qwen35.py"""
import json, sys, shutil, pathlib, tempfile, torch
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
try:
    from transformers import Qwen3_5TextConfig, Qwen3_5ForCausalLM
except ImportError:
    print("SKIP: transformers with Qwen3.5 isn't installed")
    sys.exit(0)
from safetensors.torch import save_file
from launch.engine import Model

torch.manual_seed(0)
kinds = ["linear_attention"] * 3 + ["full_attention"] + ["linear_attention"] * 3 + ["full_attention"]
cfg = Qwen3_5TextConfig(vocab_size=300, hidden_size=64, intermediate_size=128, num_hidden_layers=8, num_attention_heads=4,
                        num_key_value_heads=2, head_dim=32, linear_num_key_heads=2, linear_num_value_heads=4, linear_key_head_dim=16,
                        linear_value_head_dim=16, linear_conv_kernel_dim=4, layer_types=kinds, max_position_embeddings=4096,
                        rope_parameters={"rope_type": "default", "rope_theta": 10000000, "partial_rotary_factor": 0.25,
                                         "mrope_section": [2, 1, 1], "mrope_interleaved": True},
                        tie_word_embeddings=True, eos_token_id=1, rms_norm_eps=1e-6)
ref = Qwen3_5ForCausalLM(cfg).float().eval()
with torch.no_grad():
    for name, p in ref.named_parameters():  # random everything, norms included (they start at zero)
        p.copy_(torch.randn_like(p) * (0.5 if "norm" in name else 0.08))
        if name.endswith("A_log"):
            p.copy_(torch.rand_like(p) * 2 - 1)
ids = torch.randint(0, 300, (1, 150), generator=torch.Generator().manual_seed(1))
with torch.no_grad():
    want = ref(ids).logits[0].float()

base = pathlib.Path(tempfile.mkdtemp())
sd = {k: v.contiguous() for k, v in ref.state_dict().items() if k != "lm_head.weight"}
# 1) the plain text model (model_type qwen3_5_text)
d1 = base / "text"; d1.mkdir(parents=True)
ref.config.save_pretrained(d1); save_file(sd, d1 / "model.safetensors")
# 2) the layout Qwen publishes: qwen3_5 with text_config, weights under model.language_model., plus vision and MTP weights to skip
d2 = base / "full"; d2.mkdir(parents=True)
tc = json.loads((d1 / "config.json").read_text())
(d2 / "config.json").write_text(json.dumps({"model_type": "qwen3_5", "architectures": ["Qwen3_5ForConditionalGeneration"],
                                             "text_config": tc, "vision_config": {"depth": 2}, "tie_word_embeddings": True}))
sd2 = {k.replace("model.", "model.language_model.", 1): v for k, v in sd.items()}
sd2["model.visual.patch_embed.proj.weight"] = torch.zeros(4, 4); sd2["mtp.fc.weight"] = torch.zeros(4, 4)
save_file(sd2, d2 / "model.safetensors")

ok = True
def check(name, got, exp, tol=2e-3):
    global ok
    d = (got.float() - exp).abs().max().item()
    good = d < tol and torch.equal(got.argmax(-1), exp.argmax(-1))
    ok &= good
    print(f"{'PASS' if good else 'FAIL'}  {name}: max difference {d:.2e}")

for label, d in (("text layout", d1), ("published layout", d2)):
    m = Model(d, device="cpu", max_ctx=4096)
    assert m.dtype == torch.float32 and m.hybrid and not any(k.startswith(("model.visual", "mtp")) for k in m.w), "loaded vision/mtp weights"
    check(f"{label}, one token at a time (all 150 positions)", m.full_logits(ids[0].tolist()), want)
    t = ids[0].tolist()
    check(f"{label}, a 100-token prompt in one go", m.forward(t[:100], 0), want[99])
    check(f"{label}, then 3 tokens at once", m.forward(t[100:103], 100), want[102])
    check(f"{label}, then 47 tokens at once", m.forward(t[103:150], 103), want[149])
    # resume from a saved state inside the shared prefix
    m.forward(t[:64], 0); m.snapshot(); m.forward(t[64:150], 64)
    r = m.rewind(120)
    check(f"{label}, resumed from the saved state at {r} for a request sharing 120 tokens", m.forward(t[r:140], r), want[139])
    r = m.rewind(30)
    check(f"{label}, back to the start ({r}) when no saved state fits", m.forward(t[r:90], r), want[89])
shutil.rmtree(base, ignore_errors=True)
print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
