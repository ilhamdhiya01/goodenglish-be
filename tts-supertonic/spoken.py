"""Numbers, prices, clock times and years written out as words.

Supertonic misreads digits ("1,250", "1250", "$15.50") but reads the same
number in words correctly, so text goes through spoken() first. The patterns
are the ones the app's own content uses, plus what an AI reply may contain.
"""

from __future__ import annotations

import re

ONES = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen "
    "fourteen fifteen sixteen seventeen eighteen nineteen"
).split()
TENS = "- - twenty thirty forty fifty sixty seventy eighty ninety".split()
SCALES = ((10**12, "trillion"), (10**9, "billion"), (10**6, "million"), (1000, "thousand"))
ORDINAL = {
    "one": "first", "two": "second", "three": "third", "five": "fifth",
    "eight": "eighth", "nine": "ninth", "twelve": "twelfth",
}
LETTER_SCALE = {"k": "thousand", "m": "million", "b": "billion", "bn": "billion"}
CURRENCY = {
    "$": ("dollar", "cent"),
    "£": ("pound", "penny"),
    "€": ("euro", "cent"),
    "Rp": ("rupiah", ""),
}
UNITS = {
    "ms": "millisecond", "h": "hour", "km": "kilometer", "kg": "kilogram",
    "cm": "centimeter", "mm": "millimeter", "gb": "gigabyte", "mb": "megabyte",
}
MONTH = (
    "January|February|March|April|May|June|July|August|September|October|November|December"
)
# Before a number like 1850 these make it a year. 1900-2099 needs no hint.
YEAR_HINT = rf"(?:\b(?:in|since|from|until|till|before|after|by|year|of|{MONTH}),?\s+|\d,\s+)$"


def cardinal(n: int) -> str:
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (f"-{ONES[n % 10]}" if n % 10 else "")
    if n < 1000:
        rest = f" and {cardinal(n % 100)}" if n % 100 else ""
        return f"{ONES[n // 100]} hundred{rest}"
    for size, name in SCALES:
        if n >= size:
            rest = n % size
            joiner = " and " if rest < 100 else " "
            return f"{cardinal(n // size)} {name}" + (joiner + cardinal(rest) if rest else "")
    raise AssertionError(n)


def ordinal(n: int) -> str:
    head, sep, last = re.match(r"(.*?)([ -]?)([a-z]+)$", cardinal(n)).groups()
    if last in ORDINAL:
        last = ORDINAL[last]
    else:
        last = last[:-1] + "ieth" if last.endswith("y") else last + "th"
    return head + sep + last


def year(n: int) -> str:
    if n % 1000 < 10:  # 2000, 2005
        return cardinal(n).replace(" and ", " ")
    high, low = divmod(n, 100)
    if low == 0:
        return f"{cardinal(high)} hundred"
    return f"{cardinal(high)} " + (f"oh {ONES[low]}" if low < 10 else cardinal(low))


def plural(word: str) -> str:
    if word.endswith("y"):
        return word[:-1] + "ies"
    return word + ("es" if word.endswith("x") else "s")


def number(s: str) -> str:
    """ "1,250" or "3.75" in words. Very long digits are read one by one."""
    whole, _, frac = s.replace(",", "").partition(".")
    if len(whole) > 15 or (len(whole) > 1 and whole[0] == "0"):
        words = " ".join(ONES[int(d)] for d in whole)
    else:
        words = cardinal(int(whole or 0))
    return words + (" point " + " ".join(ONES[int(d)] for d in frac) if frac else "")


NUM = r"\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?"


def _money(m: re.Match) -> str:
    sign, amount, scale = m[1], m[2].replace(",", ""), m[3]
    big, small = CURRENCY[sign]
    if scale:
        scale = LETTER_SCALE.get(scale.lower(), scale.lower())
        return f"{number(amount)} {scale} {big if sign == 'Rp' else big + 's'}"
    whole, _, frac = amount.partition(".")
    cents = int(frac.ljust(2, "0")) if len(frac) in (1, 2) else 0
    if frac and len(frac) > 2:
        return f"{number(amount)} {big}s"
    unit = big if whole == "1" or sign == "Rp" else big + "s"
    parts = [f"{number(whole)} {unit}"] if int(whole) or not cents else []
    if cents and small:
        many = "pence" if small == "penny" else small + "s"
        parts.append(f"{cardinal(cents)} {small if cents == 1 else many}")
    return " and ".join(parts)


def _clock(m: re.Match) -> str:
    hour, minute, half = int(m[1]), int(m[2]), m[3]
    if minute == 0:
        words = cardinal(hour) if half or hour > 12 or hour == 0 else f"{cardinal(hour)} o'clock"
        if not half and (hour > 12 or hour == 0):
            words += " hundred"
    else:
        words = f"{cardinal(hour)} " + (f"oh {ONES[minute]}" if minute < 10 else cardinal(minute))
    return words + _half(half)


def _half(half: str | None) -> str:
    return f" {half[0].upper()}M" if half else ""


def _four_digits(m: re.Match) -> str:
    n = int(m[1])
    is_year = 1900 <= n <= 2099 or (
        1100 <= n < 1900 and re.search(YEAR_HINT, m.string[: m.start()], re.I)
    )
    if m[2]:  # 1990s
        return plural(year(n)) if n % 100 or n % 1000 == 0 else year(n) + "s"
    return year(n) if is_year else cardinal(n)


# "a.m." keeps its last dot when it also ends the sentence.
HALF = r"(?:\s?([ap])\.?m\b(?:\.(?=\s+[a-z]|,))?)"
RULES: tuple[tuple[re.Pattern, object], ...] = tuple(
    (re.compile(p, f), r)
    for p, f, r in (
        (r"\b24/7\b", 0, "twenty-four seven"),
        (r"\b1/2\b", 0, "one half"),
        # Money before everything else: "$1,250.50", "$1B", "Rp 50,000".
        (
            rf"(Rp|[$£€])\s?({NUM})(?:\s?(k|m|bn|b|hundred|thousand|million|billion|trillion)\b)?",
            re.I,
            lambda m: _money(m) if m[1] in CURRENCY else m[0],
        ),
        (rf"\b([01]?\d|2[0-3]):([0-5]\d)\b{HALF}?", re.I, _clock),
        (rf"\b(1[0-2]|[1-9]){HALF}", re.I, lambda m: cardinal(int(m[1])) + _half(m[2])),
        (r"\b(\d{1,3})(?:st|nd|rd|th)\b", 0, lambda m: ordinal(int(m[1]))),
        (r"(?<![\d.,-])\b(\d{4})(s?)\b(?![-,.]?\d)", 0, _four_digits),
        (r"(?<=\d)\s?[-–]\s?(?=\d)", 0, " to "),
        (rf"(?<![\w.])({NUM})\s?%", 0, lambda m: f"{number(m[1])} percent"),
        (rf"(?<![\w.])({NUM})(k|m|bn|b)\b", 0, lambda m: f"{number(m[1])} {LETTER_SCALE[m[2]]}"),
        (
            rf"(?<![\w.])({NUM})\s?(ms|h|km|kg|cm|mm|GB|MB)\b",
            0,
            lambda m: f"{number(m[1])} {UNITS[m[2].lower()]}{'' if m[1] == '1' else 's'}",
        ),
        # "Q4", "4B", "B12": the letter stays, apart from the number.
        (r"(?<=[A-Za-z])(?=\d)", 0, " "),
        (rf"({NUM})(?=[A-Za-z])", 0, lambda m: number(m[1]) + " "),
        (NUM, 0, lambda m: number(m[0])),
    )
)


# Words with two readings. In a sentence the model picks the right one; alone it
# says "red", "lyve", "teer" and the noun "REcord", while Kosakata and Pelafalan
# teach the other (measured against the same words inside sentences).
ALONE = {"read": "reed", "live": "liv", "tear": "tare", "record": "recorde"}


def spoken(text: str) -> str:
    alone = ALONE.get(text.strip(" .!").lower())
    if alone:
        return alone
    # Without the accent it says "lat" (heard in 8 of 9 tries, with it in none).
    text = re.sub(r"\b(latt)e(s?)\b", r"\1é\2", text, flags=re.I)
    if not re.search(r"\d", text):
        return text
    for pattern, repl in RULES:
        text = pattern.sub(repl, text)
    return text
