"""Math as it is said aloud, for the voice.

Two problems this solves (both heard in the formula eval):

- An equation's OCR text is often garbled ("Ot = Ot-I ... nit / + E)") and, even when it is
  right, a voice reading "f(x) = (1 / (oV(21T)))" symbol by symbol is noise.
  `looks_like_equation` spots such a line so it is not read aloud: the explanation that follows
  says what it means.
- Prose about a formula carries notation: "p_c", "P(A | B)", "\\sqrt{d_k}", "QK^T", "σ". The
  voice spells those out ("p underscore c"). `speakable` says them as a person would ("p sub c",
  "P of A given B", "the square root of d sub k", "Q K transpose", "sigma"), in English or
  Chinese.

`speakable_words` does the same word by word, for a read clip whose words light up on screen as
they are spoken: each screen word keeps its index, so the highlights still line up.
"""

from __future__ import annotations

import re

from tujie_agent.contracts import Language

GREEK_EN = {
    "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "ϵ": "epsilon",
    "ζ": "zeta", "η": "eta", "θ": "theta", "ι": "iota", "κ": "kappa", "λ": "lambda",
    "μ": "mu", "ν": "nu", "ξ": "xi", "π": "pi", "ρ": "rho", "σ": "sigma", "τ": "tau",
    "φ": "phi", "ϕ": "phi", "χ": "chi", "ψ": "psi", "ω": "omega",
    "Γ": "Gamma", "Δ": "Delta", "Θ": "Theta", "Λ": "Lambda", "Π": "Pi", "Σ": "Sigma",
    "Φ": "Phi", "Ψ": "Psi", "Ω": "Omega",
}  # fmt: skip
GREEK_ZH = {
    "α": "阿尔法", "β": "贝塔", "γ": "伽马", "δ": "德尔塔", "ε": "伊普西龙", "ϵ": "伊普西龙",
    "η": "伊塔", "θ": "西塔", "λ": "兰姆达", "μ": "缪", "π": "派", "ρ": "柔", "σ": "西格玛",
    "τ": "陶", "φ": "斐", "ϕ": "斐", "ω": "欧米伽", "Δ": "德尔塔", "Σ": "西格玛",
}  # fmt: skip
ZH_ACCENTS = {"hat": "帽", "bar": "拔", "tilde": "波浪"}
LATEX_GREEK = {name: name for name in GREEK_EN.values()} | {
    "varepsilon": "epsilon",
    "varphi": "phi",
}

SYMBOLS_EN = {
    "≈": " approximately equals ", "≤": " is at most ", "≥": " is at least ", "≠": " is not ",
    "∈": " in ", "×": " times ", "·": " times ", "−": " minus ", "±": " plus or minus ",
    "→": " goes to ", "∞": " infinity ", "∑": " the sum of ", "∏": " the product of ",
    "∫": " the integral of ", "∇": " the gradient of ", "∂": " partial ",
    "∝": " is proportional to ",
}  # fmt: skip
SYMBOLS_ZH = {
    "≈": "约等于", "≤": "小于等于", "≥": "大于等于", "≠": "不等于", "∈": "属于", "×": "乘",
    "·": "乘", "−": "减", "±": "正负", "→": "趋于", "∞": "无穷", "∑": "求和", "∏": "连乘",
    "∫": "积分", "∇": "梯度", "∂": "偏", "∝": "正比于",
}  # fmt: skip
LATEX_SYMBOLS = {
    "cdot": "·", "times": "×", "approx": "≈", "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥",
    "neq": "≠", "in": "∈", "pm": "±", "to": "→", "rightarrow": "→", "infty": "∞",
    "sum": "∑", "prod": "∏", "int": "∫", "nabla": "∇", "partial": "∂", "propto": "∝",
}  # fmt: skip

_MATH_CHARS = set("=+−-*/^_|()[]{}√∑∏∫∂∇≈≤≥·×") | set(GREEK_EN)
_WORD = re.compile(r"[A-Za-z]{3,}")
_COMMON = frozenset(
    {
        "the", "and", "are", "for", "with", "where", "its", "this", "that", "from", "into",
        "each", "over", "sum", "log", "exp", "max", "min", "mean", "loss", "rate", "step",
        "value", "weight", "weights", "output", "input", "when", "then", "given",
    }
)  # fmt: skip


def looks_like_equation(text: str) -> bool:
    """True for a line that is (mostly) an equation rather than a sentence about one: it has an
    equals sign or several math symbols, and hardly any real words. "Q, K and V are the query,
    key and value matrices" is a sentence; "mt = (31 mt-l + (1 - β1) gt" is not."""
    text = text.strip()
    if not text:
        return False
    if any("\u4e00" <= ch <= "\u9fff" for ch in text):
        return _garbled_cjk(text)
    tokens = text.split()
    math = sum(ch in _MATH_CHARS for ch in text)
    if "=" not in text and math < 4:
        return False
    words = [t for t in tokens if _WORD.fullmatch(t.strip(",.;:")) and t.isascii()]
    real = [w for w in words if w.lower().strip(",.;:") in _COMMON or len(w) >= 5]
    return len(real) * 3 < max(len(tokens), 1)


def _garbled_cjk(text: str) -> bool:
    """Math that OCR read as Chinese ("尸E （灬， 2i ） = 5而5 / 100002i / d一）"): math signs
    with lone characters between them. A Chinese sentence about a formula ("其中 d = 512 是维度")
    has runs of three or more characters."""
    runs = re.findall(r"[\u4e00-\u9fff]+", text)
    math = sum(ch in _MATH_CHARS or ch in "（）" for ch in text)
    return math >= 3 and max(len(run) for run in runs) <= 2


def is_prose(text: str) -> bool:
    """A line of words, not of symbols: half its tokens real words ("where Q, K and V are the
    query, key and value matrices"), unlike OCR of an equation ("Attention(QWiQ , ICWiK, vvvY)")."""
    if any("\u4e00" <= ch <= "\u9fff" for ch in text):
        return not _garbled_cjk(text)
    tokens = text.split()
    words = [t.strip(",.;:()") for t in tokens]
    real = [
        w
        for w in words
        if w.isalpha()
        and w.isascii()
        and (w.islower() or w.istitle())
        and (w.lower() in _COMMON or len(w) >= 3)
    ]
    return len(real) >= 2 and len(real) * 2 >= len(tokens)


def _sub_en(base: str, sub: str) -> str:
    return f"{base} sub {_minus(sub, 'en')}"


def _minus(text: str, language: Language) -> str:
    return re.sub(r"\s*[-−]\s*", " minus " if language == "en" else "减", text).strip()


def _power(base: str, exponent: str, language: Language) -> str:
    exponent = exponent.strip()
    if language == "zh":
        if exponent in ("T", "\\top", "⊤"):
            return f"{base}转置"
        if exponent in ("-1", "−1"):
            return f"{base}的逆"
        if exponent == "2":
            return f"{base}的平方"
        return f"{base}的{_minus(exponent, language)}次方"
    if exponent in ("T", "\\top", "⊤"):
        return f"{base} transpose"
    if exponent in ("-1", "−1"):
        return f"{base} inverse"
    if exponent == "2":
        return f"{base} squared"
    if exponent == "3":
        return f"{base} cubed"
    return f"{base} to the power {_minus(exponent, language)}"


def _latex(text: str, language: Language) -> str:
    """LaTeX commands into plain notation the rules below then say."""
    for _ in range(3):  # nested \frac{\sqrt{a}}{b}
        text = re.sub(
            r"\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}",
            lambda m: f"{m[2]}分之{m[1]}" if language == "zh" else f"{m[1]} over {m[2]}",
            text,
        )
        text = re.sub(r"\\sqrt\{([^{}]*)\}", r"√(\1)", text)
        text = re.sub(
            r"\\(hat|bar|tilde)\{([^{}]*)\}",
            lambda m: f"{m[2]} {m[1]}" if language == "en" else f"{m[2]}{ZH_ACCENTS[m[1]]}",
            text,
        )
    text = re.sub(
        r"\\(?:mathrm|mathbf|mathit|text|operatorname|boldsymbol)\{([^{}]*)\}", r"\1", text
    )
    text = re.sub(r"\\(left|right|big|Big|bigg|Bigg)\b", "", text)
    text = re.sub(r"\\([A-Za-z]+)", lambda m: _latex_word(m[1], language), text)
    return text


def _latex_word(name: str, language: Language) -> str:
    if name in LATEX_SYMBOLS:
        return LATEX_SYMBOLS[name]
    if name in LATEX_GREEK:
        greek = next((ch for ch, n in GREEK_EN.items() if n == LATEX_GREEK[name]), "")
        return greek or name
    if name in ("log", "ln", "exp", "max", "min", "sin", "cos", "tanh", "softmax", "arg"):
        return name
    return name


_ATOM = r"(?:[A-Za-z][A-Za-z0-9]?|[0-9]+|\))"
_GROUP = r"(?:\{([^{}]{1,24})\}|\(([^()]{1,24})\)|([A-Za-z0-9]{1,3}|[-−]?1|⊤))"


def speakable(text: str, language: Language) -> str:
    """`text` with its math notation in words, for the voice. Plain prose is left as it is."""
    if not text or not any(
        ch in text for ch in "\\_^|√=/()" + "".join(GREEK_EN) + "".join(SYMBOLS_EN)
    ):
        return text
    out = _latex(text, language)
    zh = language == "zh"

    # P(A | B) → "P of A given B"; f(x) → "f of x" (one or two letters, then a short argument).
    def call(m: re.Match[str]) -> str:
        name, inner = m[1], m[2]
        if "|" in inner or re.search(r"\s[Il]\s", inner):
            a, b = re.split(r"\s*\|\s*|\s[Il]\s", inner, maxsplit=1)
            return (
                f"在{b.strip()}条件下{a.strip()}的概率"
                if zh and name == "P"
                else (
                    f"{name}，{a.strip()}给定{b.strip()}"
                    if zh
                    else f"{name} of {a.strip()} given {b.strip()}"
                )
            )
        if zh:
            return f"{name} {inner}"
        return f"{name} of {inner}"

    out = re.sub(r"(?<![A-Za-z])([A-Za-z]{1,2})\(([^()]{1,16})\)", call, out)
    # Square roots: √(d_k), √d_k, √2.
    out = re.sub(
        r"√\s*(?:\(([^()]{1,24})\)|([A-Za-z0-9]+(?:_[A-Za-z0-9]+)?))",
        lambda m: f"根号{m[1] or m[2]}" if zh else f"the square root of {m[1] or m[2]}",
        out,
    )
    # Powers and subscripts: x^2, QK^T, x^{t-1}, p_c, x_{t-1}, β_1.
    out = re.sub(
        rf"({_ATOM})\^{_GROUP}",
        lambda m: _power(m[1], m[2] or m[3] or m[4] or "", language),
        out,
    )
    out = re.sub(
        r"([A-Za-z" + "".join(GREEK_EN) + r"])_\{?([A-Za-z0-9,+\-− ]{1,12}?)\}?(?=[\s,.;:)=]|$)",
        lambda m: f"{m[1]} {_minus(m[2], language)}" if zh else _sub_en(m[1], m[2]),
        out,
    )

    # Simple fractions between short terms: a/b, 1/2 (not words like "and/or").
    def fraction(m: re.Match[str]) -> str:
        if m[1].isalpha() and m[2].isalpha() and len(m[1]) > 1 and len(m[2]) > 1:
            return m[0]
        return f"{m[2]}分之{m[1]}" if zh else f"{m[1]} over {m[2]}"

    out = re.sub(
        r"(?<![A-Za-z])([A-Za-z0-9)]{1,3})\s*/\s*([A-Za-z0-9(√]{1,3})(?![A-Za-z])", fraction, out
    )
    # A minus sign before a term: "L = -log p" → "minus log p" (not "one-hot").
    out = re.sub(r"(?:(?<=\s)|^)[-−](?=[A-Za-z0-9(√])", "减" if zh else "minus ", out)
    if zh:
        out = out.replace("=", "等于")
        for symbol, said in SYMBOLS_ZH.items():
            out = out.replace(symbol, said)
        for letter, said in GREEK_ZH.items():
            out = out.replace(letter, said)
    else:
        out = re.sub(r"\s=\s|(?<=[A-Za-z0-9)])=(?=[A-Za-z0-9(])", " equals ", out)
        for symbol, said in SYMBOLS_EN.items():
            out = out.replace(symbol, said)
        for letter, said in GREEK_EN.items():
            out = re.sub(rf"(?<=[A-Za-z0-9]){letter}", f" {said}", out)
            out = out.replace(letter, said)
    out = re.sub(r"[{}\\]", "", out)
    out = re.sub(r"\s+([,.;:!?，。；：])", r"\1", out)
    return re.sub(r" {2,}", " ", out).strip()


def speakable_words(words: list[str], language: Language) -> list[str]:
    """`speakable` word by word, so each screen word keeps its index for the highlights. Inside
    "P(A I B)" (OCR reads the bar as I or l), the bar becomes "given"."""
    out: list[str] = []
    open_call = False
    for word in words:
        if re.match(r"^[A-Za-z]{1,2}\(", word) and ")" not in word:
            open_call = True
            name, rest = word.split("(", 1)
            out.append(f"{name} {rest}" if language == "zh" else f"{name} of {rest}")
            continue
        if open_call and word in ("|", "I", "l"):
            out.append("给定" if language == "zh" else "given")
            continue
        if open_call and word.endswith(")"):
            open_call = False
            out.append(speakable(word[:-1], language))
            continue
        out.append(speakable(word, language))
    return out
