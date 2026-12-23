"""The model's reasoning (<think>…</think>) is sent apart from its answer.  python3 tests/test_think.py"""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from launch.chat import ThinkSplit, prompt_opens_thinking  # noqa: E402


def run(chunks, inside):
    t, r_all, a_all = ThinkSplit(inside), "", ""
    for c in chunks:
        r, a = t.feed(c)
        r_all, a_all = r_all + r, a_all + a
    r, a = t.finish()
    return r_all + r, a_all + a


CASES = [
    ("the prompt opened the reasoning (Qwen3.5 / Qwen3)", ["Let me think", " about it.\n</th", "ink>\n\nParis is", " the capital."], True,
     ("Let me think about it.\n", "Paris is the capital.")),
    ("the reply opens and closes it", ["<think>\nhmm</think>\n\nAnswer"], False, ("\nhmm", "Answer")),
    ("no reasoning at all", ["Plain answer with no ", "reasoning."], False, ("", "Plain answer with no reasoning.")),
    ("tags split across chunks, twice", ["<th", "ink>a</think>b <think>c</think>d"], False, ("ac", "b d")),
    ("cut off while still reasoning", ["still thinking at the end <"], True, ("still thinking at the end <", "")),
    ("a '<' in the answer isn't a tag", ["a < b and 1 <thi"], False, ("", "a < b and 1 <thi")),
]
ok = True
for name, chunks, inside, want in CASES:
    got = run(chunks, inside)
    good = got == want
    ok &= good
    print(("PASS " if good else "FAIL ") + name + ("" if good else f": got {got!r}, want {want!r}"))
for prompt, want in (("<|im_start|>assistant\n<think>\n", True), ("<|im_start|>assistant\n<think>\n\n</think>\n\n", False), ("<|im_start|>assistant\n", False)):
    good = prompt_opens_thinking(prompt) == want
    ok &= good
    print(("PASS " if good else "FAIL ") + f"prompt ending {prompt[-12:]!r} opens the reasoning: {want}")
print("ALL PASS" if ok else "SOME FAILED")
sys.exit(0 if ok else 1)
