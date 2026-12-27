import re

import pytest

from spoken import cardinal, ordinal, spoken


@pytest.mark.parametrize(
    "text, words",
    [
        # Plain numbers.
        ("It costs 1,250 in total.", "It costs one thousand two hundred and fifty in total."),
        ("We sold 1250 tickets.", "We sold one thousand two hundred and fifty tickets."),
        ("Our goal for Q4 is 10,000 users.", "Our goal for Q four is ten thousand users."),
        ("It takes me 20 minutes.", "It takes me twenty minutes."),
        ("I could agree to 150.", "I could agree to one hundred and fifty."),
        ("It is 3.75 now.", "It is three point seven five now."),
        ("about 1,005,000 people", "about one million five thousand people"),
        ("Hi, I'm Ayu from 4B.", "Hi, I'm Ayu from four B."),
        ("I can't run 5k.", "I can't run five thousand."),
        ("a 10-minute walk", "a ten-minute walk"),
        ("Allow 10-15 minutes.", "Allow ten to fifteen minutes."),
        ("Our uptime is 99.9%.", "Our uptime is ninety-nine point nine percent."),
        ("under 200ms.", "under two hundred milliseconds."),
        ("reply within 24h.", "reply within twenty-four hours."),
        ("monitored 24/7.", "monitored twenty-four seven."),
        ("agent 007", "agent zero zero seven"),
        # Prices.
        ("$15.50", "fifteen dollars and fifty cents"),
        ("$1", "one dollar"),
        ("$0.99", "ninety-nine cents"),
        ("$1.01", "one dollar and one cent"),
        ("$1,250.", "one thousand two hundred and fifty dollars."),
        ("$1250", "one thousand two hundred and fifty dollars"),
        ("$2024", "two thousand and twenty-four dollars"),
        ("It was acquired for $1B.", "It was acquired for one billion dollars."),
        ("$2.5 million", "two point five million dollars"),
        ("£3.20", "three pounds and twenty pence"),
        ("€40", "forty euros"),
        ("Rp 50,000", "fifty thousand rupiah"),
        # Clock times.
        ("The train arrives at 8:15.", "The train arrives at eight fifteen."),
        ("The bell rings at 7:30 AM.", "The bell rings at seven thirty AM."),
        ("At 9:05 p.m. we left.", "At nine oh five PM we left."),
        ("We close at 5 p.m.", "We close at five PM."),
        ("Come at 9:00.", "Come at nine o'clock."),
        ("Come at 9:00 AM.", "Come at nine AM."),
        ("The 14:45 train", "The fourteen forty-five train"),
        # Years.
        ("two days ago, in 2022", "two days ago, in twenty twenty-two"),
        ("since 2019.", "since twenty nineteen."),
        ("in 2005", "in two thousand five"),
        ("in 2000", "in two thousand"),
        ("in 1907", "in nineteen oh seven"),
        ("in 1900", "in nineteen hundred"),
        ("built in 1850", "built in eighteen fifty"),
        ("the 1990s", "the nineteen nineties"),
        ("the 1800s", "the eighteen hundreds"),
        ("on May 4, 2021", "on May four, twenty twenty-one"),
        # Ordinals.
        ("on December 25th.", "on December twenty-fifth."),
        ("in the 14th century", "in the fourteenth century"),
    ],
)
def test_words(text, words):
    assert spoken(text) == words


def test_text_without_digits_is_untouched():
    for t in ("Say ship again.", "I'd've called if I knew.", "How much is it? $"):
        assert spoken(t) == t


def test_latte_keeps_its_last_vowel():
    assert spoken("Two lattes and an iced latte, please.") == "Two lattés and an iced latté, please."
    assert spoken("Latte art") == "Latté art"
    assert spoken("latter") == "latter"


def test_two_way_words_said_alone():
    assert [spoken(t) for t in ("read", "Live.", "tear", "record")] == ["reed", "liv", "tare", "recorde"]
    for t in ("Say live again.", "I read a book.", "red", "lives"):
        assert spoken(t) == t


def test_ordinals():
    assert [ordinal(n) for n in (1, 2, 3, 12, 20, 21, 30, 100)] == [
        "first", "second", "third", "twelfth", "twentieth", "twenty-first",
        "thirtieth", "one hundredth",
    ]


def test_never_leaves_a_digit():
    for t in ("+62 812-3456-7890", "1.2.3", "v2.0", "3/4", "12:99", "0", "1,2", "10/12/2026", "9" * 40):
        assert not re.search(r"\d", spoken(t)), spoken(t)


def test_cardinal_joins_and():
    assert cardinal(1005) == "one thousand and five"
    assert cardinal(2_000_000) == "two million"
