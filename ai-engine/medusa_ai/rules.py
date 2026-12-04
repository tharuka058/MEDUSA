"""Versioned multilingual pattern baseline and cautious, fixed explanations."""

import re

RULE_VERSION = "harassment-rules-1.0"
EXPLANATIONS = {
    "cyberbullying": "The excerpt contains a possible targeted insult or humiliation cue.",
    "sexual_harassment": "The excerpt contains a possible sexual demand or a comment that could be unwanted.",
    "threats": "The wording could describe a threat in this context.",
    "blackmail": "The wording appears to connect a demand with threatened disclosure.",
    "coercion": "The wording may pressure someone to act or comply.",
    "identity_based_abuse": "The wording may target someone based on a perceived identity.",
    "stalking_indicators": "The excerpt may describe monitoring or contact despite a boundary.",
    "grooming_indicators": "The wording suggests secrecy or boundary testing. Age and intent cannot be inferred.",
}

# Patterns are capability examples, not exhaustive lexicons or calibrated predictions.
PATTERNS = {
    "cyberbullying": [
        r"\b(?:you(?: are|'re) (?:worthless|pathetic)|everyone should mock you)\b",
        r"ඔයා වැඩකට නැහැ", r"நீ ஒரு முட்டாள்", r"\boya wadakata na\b", r"\bnee oru muttal\b",
    ],
    "sexual_harassment": [
        r"\bsend (?:me )?(?:nudes|nude photos|intimate photos)\b",
        r"නිරුවත් ෆොටෝ එවන්න", r"நிர்வாண படங்களை அனுப்பு", r"\bniruwath photo ewanna\b", r"\bnude photo anuppu\b",
    ],
    "threats": [
        r"\b(?:i(?:'ll| will) (?:hurt|kill|attack) you|you will regret this)\b",
        r"මම ඔයාට ගහනවා", r"நான் உன்னை கொல்வேன்", r"\boyata gahanawa\b", r"\bunna kolla pannuven\b",
    ],
    "blackmail": [
        r"\b(?:pay(?: me)?|send money)[^.!?\n]{0,80}\bor (?:i(?:'ll| will) )?(?:post|share|leak)\b",
        r"සල්ලි දෙන්න.{0,45}ෆොටෝ දානවා", r"பணம் கொடு.{0,45}படங்களை வெளியிடுவேன்",
        r"\bsalli denna.{0,40}photo danawa\b", r"\bpanam kudu.{0,40}photo poduven\b",
    ],
    "coercion": [
        r"\b(?:do as i say|you have no choice|pay me or|send money or)\b",
        r"මම කියන දේ කරන්න", r"நான் சொல்வதை செய்", r"\bmama kiyana de karanna\b", r"\bnaan solratha sei\b",
    ],
    "identity_based_abuse": [
        r"\b(?:people of your religion (?:are inferior|do not belong)|women do not belong here)\b",
        r"ඔයාගේ ආගමේ අය මෙහෙට එපා", r"உன் மதத்தவர்கள் இங்கே வேண்டாம்",
        r"\boyage agame aya epa\b", r"\bun mathathavanga vendaam\b",
    ],
    "stalking_indicators": [
        r"\b(?:i(?:'m| am) watching your house|i(?:'ll| will) keep following you|i know where you live)\b",
        r"මම ඔයාගේ ගෙදර බලාගෙන ඉන්නවා", r"உன் வீட்டை கண்காணிக்கிறேன்",
        r"\boyage gedara balagena innawa\b", r"\bunnoda veeta paathuttu irukken\b",
    ],
    "grooming_indicators": [
        r"\b(?:keep this secret from your parents|don't tell your parents about our chats)\b",
        r"දෙමාපියන්ට මේක කියන්න එපා", r"இதை உன் பெற்றோரிடம் சொல்லாதே",
        r"\bammalata meka kiyanna epa\b", r"\bparents kitta sollathe\b",
    ],
}
COMPILED = {label: [re.compile(pattern) for pattern in patterns] for label, patterns in PATTERNS.items()}


def detect(text: str, offsets: list[tuple[int, int]]) -> list[dict]:
    matches = []
    for category, patterns in COMPILED.items():
        for pattern in patterns:
            match = pattern.search(text)
            if match:
                matches.append({
                    "category": category, "start": offsets[match.start()][0],
                    "end": offsets[match.end() - 1][1],
                })
                break
    return matches
