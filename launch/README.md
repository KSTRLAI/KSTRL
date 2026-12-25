# Kestrel Server

A local AI runner with its own inference engine, the **Kestrel engine**. It downloads models from Hugging Face, runs them on your GPU (or CPU), and serves an OpenAI-compatible API that KSTRL connects to. It also handles API keys and daily usage for every KSTRL install.

> Basic first version: it works end to end, but it isn't pretty or fast yet. See **Limits** below.

## Download (Windows)

Get **Kestrel-Server-Setup.exe** from the KSTRL repo's Releases page (the `launch-v…` pre-release) and run it: it installs Kestrel Server for your user (no admin), adds Start menu and desktop shortcuts, lists it in Settings → Apps, and updates itself from inside the app. (Kestrel-Server.exe on the same page runs without installing.) The first run sets up Kestrel Server's own Python and PyTorch: the GPU version if you have an NVIDIA card (about 2.5 GB), otherwise the CPU version (about 250 MB). Everything goes in `%LOCALAPPDATA%\Launch`, and models in `%USERPROFILE%\.launch\models`.

Double-clicking opens the Kestrel Server window, styled like KSTRL: **Models** (download from Hugging Face, delete), **Server** (pick a model, port, context size, start/stop, copy the API URL for KSTRL), **Chat** (test the running model), **API Keys**, **Accounts** (people who signed up from KSTRL) and **Settings** (updates, runtime, files). The window is a local web page shown in a Microsoft Edge app window; it's only reachable from this PC and needs a per-run token. Set `LAUNCH_CLASSIC=1` to get the old plain window. You can also run Kestrel Server from a terminal with the same commands as below, e.g. `Kestrel-Server.exe serve Qwen/Qwen2.5-Coder-7B-Instruct --port 8000`.

To build the exe yourself, run the **Build Kestrel Server** workflow on GitHub (Actions tab).

## Install from source

Needs Python 3.10+.

```bash
cd launch
pip install -e .
```

With an NVIDIA GPU, install PyTorch with CUDA first, following the instructions at pytorch.org (pick your CUDA version), then run `pip install -e .`. Apple Silicon Macs use the GPU automatically.

## Use it

```bash
launch pull Qwen/Qwen2.5-Coder-7B-Instruct      # download from Hugging Face
launch list                                      # what's downloaded
launch run Qwen/Qwen2.5-Coder-7B-Instruct "Write a Python function that reverses a string"
launch serve Qwen/Qwen2.5-Coder-7B-Instruct --host 0.0.0.0 --port 8000
```

Private or gated models need a Hugging Face token: `launch pull <repo> --token hf_…`, or set `HF_TOKEN`.

`serve` options: `--ctx 8192` (context length), `--device cuda|mps|cpu`, `--no-auth` (no keys, only for use on your own PC).

## API

| Endpoint | What it does |
|---|---|
| `GET /v1/models` | The loaded model |
| `POST /v1/chat/completions` | OpenAI-compatible chat, streaming, tool calling, `stream_options.include_usage` |
| `POST /v1/kstrl/register` | Gives each KSTRL install its own Free key (same `install_id` gets the same key; max 3 new keys per IP per day) |
| `GET /v1/kstrl/account` | Plan and today's usage for a key |
| `POST /v1/kstrl/crash` | Crash reports from KSTRL (saved to `~/.launch/crash.log`) |
| `GET /health` | Status check |

Every endpoint except register and health needs `Authorization: Bearer <key>`.

Daily limits: Free 2,500 credits, MAX 50,000 (UTC days). The credits formula matches KSTRL (`docs/website-login.md` in the KSTRL repo). When a key runs out, chat returns 429 `usage_limit`.

## Keys

```bash
launch keys list                          # every key with today's usage
launch keys create --plan max --name Amir # make a key by hand (shown once)
launch keys plan sk-launch-abc123 max     # upgrade a key (prefix, full key or install id)
launch keys revoke sk-launch-abc123
launch keys ban <install id>
```

Keys and usage live in `~/.launch/launch.db`; models live in `~/.launch/models/`.

## Kestrel finds Kestrel Server by itself — no key needed

Kestrel Server announces itself on your local network (UDP port 41234, and it answers "kestrel?" on 41235), so every Kestrel
on the network finds and connects to it without an address. Kestrel also checks this PC and the shared server below.
If it can't find any, it says "Couldn't locate server" and keeps looking.

Kestrel doesn't need an API key: it's identified by its install and gets the Free plan (Settings → Access and API
sales → Kestrel without a key; on by default). Accounts still get their plan. Revoking a key deletes it, and Kestrel
Code deletes its copy too and carries on without one.

## Selling API usage

People who want Kestrel in their own apps buy usage in Kestrel → Settings → API and create keys there. Keys draw from
the account's prepaid balance and stop at zero. To turn this on, paste a Stripe secret key in Kestrel Server → Settings → Access and
API sales, and set what one pack is (default 100,000 credits for .00). Payments go through Stripe Checkout and are
credited once Stripe confirms them.

## One server for every Kestrel

Nobody needs Kestrel Server on their own PC: every copy of Kestrel connects to one Kestrel Server, yours.

1. In Kestrel Server, start the server with **Require API keys** on.
2. Server page → **Public internet access**: turn it on (Quick tunnel works; its address changes on every start).
3. Server page → **Kestrel server**: turn it on and paste a GitHub fine-grained token for KSTRLAI/KSTRL with **Contents: Read and write**. The token stays in Kestrel Server's settings on your PC.

Kestrel Server then publishes the server's public address as `server.json` on the `kestrel-server` pre-release of the Kestrel repo, and updates it whenever the address changes. Kestrel reads it at startup, every 30 minutes and whenever the server stops answering, so installs follow a new quick-tunnel address by themselves. Sign-up, automatic Free keys, plans and usage all happen on your Kestrel Server.

To run Kestrel Server on a PC nobody sits at (a home server, a remote machine), start it with `Kestrel-Server.exe --background`: the full app — server, keys, tunnel and sharing — with no window. It keeps running until you stop it.

Kestrel only accepts an `https://` address from that file. A permanent address (your own Cloudflare tunnel, or `KSTRL_API_URL` set as an Actions variable before a build) also works and is used when the file is missing. On the PC running Kestrel Server, Settings → Models → Model Server → Find Kestrel Server on this PC connects to it directly.

## The Kestrel engine

`launch/engine.py`, written from scratch on PyTorch tensors. It doesn't use llama.cpp or Hugging Face transformers:

- Reads `config.json` and the `.safetensors` weights directly (sharded checkpoints included).
- Architectures: **Llama 1/2/3.x, Mistral, Qwen2/2.5/3 (incl. Coder), Qwen3.5 (dense, text: chat without images), Qwen2-MoE and Qwen3-MoE, Mixtral, Gemma 1/2/3 (text), Phi-3/3.5/4-mini, IBM Granite, OLMo 2/3, StarCoder2, SmolLM3, Seed-OSS, Arcee**, plus everything built on them (DeepSeek-R1-Distill, TinyLlama, SmolLM2…). Weights from `.safetensors` or PyTorch `.bin`.
- **Every other model** on Hugging Face that works with the standard `transformers` library runs too: when the Kestrel engine can't read a model (its architecture, format or tokenizer), Kestrel Server loads it with Hugging Face transformers instead, on the GPU (spilling to system memory if it doesn't fit) or the CPU. Models that need their own code from the repo (`trust_remote_code`) aren't run.
- Rotary scaling: Llama 3, linear, YaRN and LongRoPE, plus partial rotary; sliding-window attention; logit soft-capping.
- Your own fine-tunes: a merged model folder (config.json + .safetensors + tokenizer.json), or a LoRA adapter folder (adapter_config.json + adapter_model.safetensors, e.g. from Unsloth/PEFT) — the adapter is merged into its base model as it loads, and the base is downloaded automatically (Unsloth `-bnb-4bit` bases map to their full-precision repo). Use **Add from file** on the Models page.
- **GGUF** (llama.cpp's format): downloads like `owner/name-GGUF:Q4_K_M` or a local `.gguf` via Add from file. Imported once into Kestrel Server's layout — Q4_0/Q4_1/Q5_0/Q5_1/Q8_0/Q4_K/Q5_K/Q6_K weights keep their exact stored codes and block scales (no re-rounding), so a Q4_K_M model uses about as much GPU memory as its file. Tokenizer and chat template are rebuilt from the GGUF. Other types (Q2_K, Q3_K, IQ*) are converted to 4-bit NF4.
- bitsandbytes 4-bit (NF4/FP4, incl. double quantization) and 8-bit checkpoints — e.g. Unsloth `-bnb-4bit` uploads and `merged_4bit` saves. On an NVIDIA GPU 4-bit weights stay packed (about a quarter of bf16's memory), so an 8 GB card runs 7B models.
- 8-bit weights (per-row int8) when a model doesn't fit on the GPU at full size — about half the memory, so a 16 GB card runs 7–8B models. Force with `LAUNCH_QUANT=int8` or turn off with `LAUNCH_QUANT=off`.
- **Access from anywhere**: Server page → Public internet access starts a Cloudflare Tunnel (quick: free, random https address; or your own tunnel token for a permanent hostname). API keys are always required.
- **Accounts** made from KSTRL's Sign up screen get two keys, Free and MAX; only the one matching the account's plan works, and KSTRL switches automatically when you change the plan in Kestrel Server's Accounts page.
- Picks the device for you: the GPU if the model fits in its memory (bf16 on RTX 30xx and newer, fp16 on older cards, full precision for Gemma on older cards), otherwise the CPU, and says why.
- RMSNorm, rotary embeddings (with Llama 3 scaling), grouped-query attention, Qwen's QKV biases and Qwen3's Q/K norms, and SwiGLU.
- A preallocated KV cache with prefix reuse, so follow-up messages in a chat don't re-process the whole conversation.
- Sampling with temperature, top-k and top-p; streaming text that's safe for multi-byte characters.
- Chat formatting with each model's own template (`tokenizer_config.json`), and tool calls parsed from `<tool_call>` blocks (Qwen/Hermes style).

Tested to give the same outputs as Hugging Face's reference implementation (differences around 1e-7) on Qwen2, Qwen3 and Llama-3-style models.

### How much memory models need (16-bit on GPU)

| Model size | VRAM |
|---|---|
| 1.5B | ~4 GB |
| 7B | ~16 GB |
| 14B | ~30 GB |

On CPU it uses 32-bit floats: twice the memory and much slower. CPU is only practical for models of about 1.5B or smaller.

## Limits (next steps)

- **One request at a time** (others wait in line); no batching yet.
- **No quantization yet,** so 4-bit/8-bit models such as `-bnb-4bit` repos can't load. Use the full-precision repos.
- **Text only:** images sent from KSTRL are replaced with a note.
- **Tool calls follow the Qwen/Hermes format.** Qwen2.5-Coder and Qwen3 work best with KSTRL's agent.
- **One model per server.** Run another `launch serve` on a different port for a second model.
