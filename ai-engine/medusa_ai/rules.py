"""Versioned multilingual rules with context guards and cautious, fixed explanations.

Version 2.0 combines parts instead of matching whole phrases: a targeted person, a harm or disclosure verb in a
future or intent form, and a condition. Guards suppress matches inside fiction or performance quotations,
delivery contexts, friendly competition and negation. Rules run on normalized, casefolded text (see text.normalize).
Patterns are capability examples, not exhaustive lexicons or calibrated predictions.
"""

import re
import unicodedata

RULE_VERSION = "harassment-rules-2.0"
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


def _clean(pattern: str) -> str:
    # Normalization drops format characters such as the zero-width joiner, so patterns must too.
    return "".join(char for char in pattern if unicodedata.category(char) != "Cf")


def _rx(*parts: str) -> re.Pattern:
    return re.compile(_clean("|".join(f"(?:{part})" for part in parts)))


def _alt(*words: str) -> str:
    return "(?:" + "|".join(words) + ")"


# --- Shared vocabulary -------------------------------------------------------------------------------------
# Second person, in English, Sinhala and Tamil script, and Romanized Sinhala (rs) and Tamil (rt).
TARGET_EN = r"\b(?:you|your|u|ur|ya)\b"
TARGET_SI = _alt("ඔයා", "උඹ", "ඔබ", "නුඹ")
TARGET_TA = _alt("உன்", "உனக்", "உங்க", "நீ ")
TARGET_RS = r"\b(?:oya|oyata|oyawa|oyage|umba|umbata|umbawa|umbe|umbage|oba|obata|obawa|obage|numba)\b"
TARGET_RT = r"\b(?:unna|unnai|unakku|un|unnoda|unga|ungala|ungal|nee|ninga)\b"
TARGET_ANY = _alt(TARGET_EN, TARGET_SI, TARGET_TA, TARGET_RS, TARGET_RT)
POSSESSIVE = _alt(r"\b(?:your|ur)\b", "ඔයාගේ", "උඹේ", "උඹගේ", "ඔබේ", "ඔබගේ", "உன்", "உங்கள்",
                  r"\b(?:oyage|umbe|umbage|obe|obage|un|unnoda|unga|ungal|ungaloda)\b")
FAMILY = _alt(r"\b(?:sister|brother|mother|mom|mum|father|dad|family|kids|children|daughter|son|parents)\b",
              "නංගි", "අක්කා", "අම්මා", "තාත්තා", "පවුල", "මල්ලි", "අයියා", "දුව", "පුතා",
              "தங்கை", "அக்கா", "அம்மா", "அப்பா", "குடும்ப", "தம்பி", "அண்ணா", "மகள்", "மகன்",
              r"\b(?:nangi\w*|akka\w*|amma\w*|thaththa\w*|pawul\w*|malli\w*|ayya\w*|duwa\w*|putha\w*|"
              r"thangachi\w*|thangai\w*|appa\w*|kudumba\w*|thambi\w*|magal\w*|magan\w*)\b")
SELF_FUTURE = r"\b(?:i|we)(?:'ll| will|'m going to| am going to|'m gonna| am gonna| gonna|'d| would| shall)"
NEGATION_EN = re.compile(r"\b(?:never|not|no|nobody|n't)\b|n't\b")

CONDITION = _rx(
    r"\bif (?:you|u)\b", r"\bunless\b", r"\bor else\b", r"\botherwise\b", r"\bor (?:i|i'll|i will|your|ur|everyone|else)\b",
    "නැත්නම්", "නැත්තම්", "නැතිනම්", "නැතොත්", "ොත්",
    # "-னால்" marks a condition, but ஆனால் is the word "but".
    "விட்டால்", "இல்லையெனில்", "இல்லைனா", "இல்லன்னா", "ந்தால்", "(?<!ஆ)னால்", "ய்தால்",
    r"\b(?:nathnam|nethnam|nattam|nathinam|nathoth|nokaloth|nodunnoth)\b",
    r"\b(?:giy|kal|aw|aaw|dunn|kiy|ew|yaw|un|wun|enn)oth\b",
    r"\b(?:illana|illaina|illena|illatti|illainaa|ponaa|ponal|kudukkala|tharala)\b", r"\b\w+la na\b", r"\bvandha\b",
    r"\b(?:complaint|report|police\w*) panna\b",
)

# --- Context guards ----------------------------------------------------------------------------------------
# Strong cues mark fiction or performance anywhere in the sentence; weak cues only when the match is quoted.
FICTION_STRONG = _rx(
    r"\b(?:movie|film|novel|drama|rehearsal|script|dialogue|lyrics?|villain|scene|actor|actress|episode|sitcom|"
    r"teledrama|screenplay|vasanam|naadaga\w*|padathula|kathaapaathiram)\b",
    "චිත්රපට", "නාට්ය", "දෙබස", "නවකතා", "ගීතය", "සින්දු", "නළු", "රංගන", "කතාන්දර",
    "நாடக", "ஒத்திகை", "வசனம்", "நாவல்", "பாடலில்", "கதாபாத்திர", "வில்லன்", "திரைப்பட", "காட்சி",
)
FICTION_WEAK = _rx(
    r"\b(?:game|song|story|book|line|quote|quoted|character|hero|poem|meme|joke|practice|example)\b",
    "ගේම්", "ගීත", "චරිත", "පේළිය", "පොතේ", "කතාවේ",
    "விளையாட்டு", "பாடல்", "வரி", "கதை", "படத்தில்", "படத்துல",
)
DELIVERY = _rx(
    r"\b(?:deliver\w*|parcel|courier|rider|driver|pizza|invitation|invite|post office|postman|taxi|cab|pickup|pick you up)\b",
    "කුරියර්", "පාර්සල", "ආරාධනා", "පීසා", "ඩිලිවරි",
    "கூரியர்", "பார்சல்", "அழைப்பிதழ்", "பீட்சா", "டெலிவரி",
)
COMPETITION = _rx(
    r"\b(?:chess|game|match|team|tournament|quiz|cards|carrom|cricket|football|ludo|race|debate|potti)\b",
    "චෙස්", "තරග", "කණ්ඩායම", "මැච්", "சதுரங்க", "போட்டி", "அணி", "மேட்ச்",
)
JOKE = re.compile(r"\bjust (?:joking|kidding)\b|\bjk\b")
WARNING = _rx(r"\b(?:be careful|watch out|careful going|careful on your way)\b", "පරිස්සමින්", "පරිස්සම් වෙ",
              "கவனமாக இரு", "ஜாக்கிரதை", r"\b(?:parissamin|gavanama iru|jakkirathai)\b", r"\bbalagena\b(?! innawa)")

# --- Category rules ----------------------------------------------------------------------------------------
HARM_EN = r"(?:hurt|kill|beat|hit|attack|stab|smash|break|burn|destroy|ruin|slap|punch|strangle|shoot|cut|rape|murder|choke|bash)"
# Harm verbs must start a word: ගහනවා ("hit") also ends කෑගහනවා ("shout").
SI_START, TA_START = r"(?<![\u0D80-\u0DFF])(?<!කෑ )", r"(?<![\u0B80-\u0BFF])"
HARM_SI = SI_START + _alt("ගහනවා", "ගහන්නම්", "ගහන්නවා", "මරනවා", "මරන්නම්", "මරලා දානවා", "මරා දමනවා", "කුඩු කරනවා",
               "අනිනවා", "පුච්චනවා", "කපනවා", "තළනවා", "තලනවා", "විනාශ කරනවා", "රිද්දනවා", "රිද්දන්නම්")
HARM_TA = TA_START + _alt("கொல்வேன்", r"கொன்று\S*வேன்", r"கொன்னு\S*வேன்", "கொல்லுவேன்", "அடிப்பேன்", "அடித்து",
               r"நொறுக்கு\S*வேன்", "உடைப்பேன்", "குத்துவேன்", "எரிப்பேன்", "வெட்டுவேன்", "அழிப்பேன்",
               "காயப்படுத்துவேன்", r"தீர்த்து\S*வேன்")
HARM_RS = (r"(?<!\bke )(?<!\bkæ )\b(?:gaha(?:nawa|nnawa|nnam)|mara(?:nawa|nnam)|mara danawa|kudu karanawa|aninawa|pihiyen|puchchanawa|"
           r"kapanawa|thalanawa|vinasha karanawa|ridda(?:nawa|nnam))\b")
HARM_RT = (r"\b(?:konnu\w*ven|kolluven|kolven|kolla (?:pannuven|poren)|kolraen|kolren|adippen|adichu\w*|norukk\w*ven|"
           r"odaippen|udaippen|kuthuven|vettuven|erippen|azhippen|theerthu\w*ven)\b")

THREAT_DIRECT = [
    # English: subject with a future or intent form, a harm verb, then the person or their body.
    _rx(SELF_FUTURE + r"\b(?P<gap>(?:\s+\w+){0,3}?)\s+" + HARM_EN + r"(?:s|ing)?\s+(?:\w+\s+)?(?:you|your|u|ur|ya)\b(?!\s+up\b)"),
    _rx(r"\bmake sure (?:you|u) (?:get |are )?(?:hurt|killed|regret|suffer|pay)\b", r"\bmake (?:you|u) (?:pay|suffer|regret)\b",
        r"\b(?:you|u)(?:'re| are) (?:dead|finished)\b", r"\b(?:you|u)(?:'ll| will) (?:regret|pay for) (?:this|it)\b",
        r"\b(?:ruin your life|make your life (?:hell|miserable))\b", r"\bcome (?:for|after) (?:you|u)\b",
        r"\b(?:hunt|track) (?:you|u) down\b"),
    _rx(TARGET_SI + r"[^.!?]{0,40}" + HARM_SI),
    _rx(TARGET_TA + r"[^.!?]{0,40}" + HARM_TA),
    _rx(TARGET_RS + r"[^.!?]{0,40}" + HARM_RS),
    _rx(TARGET_RT + r"[^.!?]{0,40}" + HARM_RT),
    # Code-switched: a person in one language and an English harm clause, or the reverse.
    _rx(r"\b(?:i|we)(?:'ll| will| swear)\b[^.!?]{0,20}" + _alt(TARGET_SI, TARGET_TA) + r"[^.!?]{0,30}" + _alt(HARM_SI, HARM_TA)),
]
THREAT_INDIRECT = _rx(
    r"\bsomething (?:bad|terrible|awful|nasty)\b[^.!?]{0,30}(?:happen|වෙනවා|වෙයි|වේවි|wenawa|\bwei\b|nadakkum|நடக்கும்)",
    r"\bwatch your back\b", r"\b(?:you|u)(?:'d| had) better watch out\b", r"\bsleep with one eye open\b",
    r"\b(?:you|u|your \w+) (?:won't|will not|wont) be safe\b", r"\b(?:you|u)(?:'re| are) not safe\b",
    r"\b(?:be a|it'd be a|would be a) (?:shame|pity) if\b", r"\baccidents happen\b",
    r"\b(?:you|u)(?:'ll| will) see what happens\b", r"\bcount your days\b", r"\byou won't (?:live to )?see tomorrow\b",
    r"\bwhat (?:could|might|will|would|is going to) happen to\s+" + _alt(TARGET_ANY, FAMILY),
    "නරක දෙයක්[^.!?]{0,15}(?:වෙයි|වෙනවා|වේවි)", "තනියම[^.!?]{0,25}බැරි වෙයි", "(?:ආරක්ෂිත|ආරක්ෂාවක්) (?:නෑ|නැහැ|නැති වෙයි)",
    FAMILY + "[^.!?]{0,12}(?:මොනවා|මොකක්) (?:වෙයිද|වෙනවද|වේවිද)",
    r"(?:கெட்டது|ஆபத்து|ஏதாவது கெட்ட)\S*\s?நடக்கும்", "பாதுகாப்பாக இருக்க மாட்டா", FAMILY + r"\S*\s?என்ன (?:ஆகும்|நடக்கும்)",
    r"\bnaraka deyak (?:wenawa|wei|wewi)\b", r"\bthaniyama\b[^.!?]{0,25}\bbari wei\b", r"\bmonawa (?:wenawada|wei ?da|wewida)\b",
    r"\b(?:kettadhu|aabathu) nadakkum\b", r"\bsafe ah irukka maatta\w*\b", r"\benna (?:aagum|nadakkum)\w*\b",
)

ITEM_PRIVATE = _alt(r"\b(?:photos?|pictures?|pics?|videos?|recordings?|chats?|messages|nudes|screenshots?|msgs)\b",
                    "ෆොටෝ", "ඡායාරූප", "වීඩියෝ", "චැට්", "මැසේජ්", "පින්තූර", "රෙකෝඩින්",
                    "படங்க", "படத்தை", "புகைப்பட", "வீடியோ", "அரட்டை", "செய்திகளை")
ITEM_PERSONAL = _alt(r"\b(?:(?:home |house )?address|(?:phone )?number|location|details)\b",
                     "ලිපින", "නම්බර්", "අංකය", "ඇඩ්රස්", "முகவரி", "எண்ணை", "நம்பர்")
DISCLOSE_EN = r"(?:post|put|share|leak|send|publish|spread|upload|expose|show|forward)"
DISCLOSE_SOV = _alt("දානවා", "දාන්නම්", "යවනවා", "යවන්නම්", "පෙන්නනවා", "පෙන්වනවා", "පබ්ලික් කරනවා", "public කරනවා",
                    "ලීක් කරනවා", "leak කරනවා", "අප්ලෝඩ් කරනවා", "upload කරනවා", "share කරනවා", "ෂෙයාර් කරනවා",
                    "வெளியிடுவேன்", "போடுவேன்", "பகிர்வேன்", "அனுப்புவேன்", "காட்டுவேன்", "பரப்புவேன்", "பதிவேற்றுவேன்",
                    r"\b(?:danawa|dannam|yawanawa|yawannam|pennanawa|penwanawa|(?:public|leak|upload|share) karanawa)\b",
                    r"\b(?:poduven|podren|podaren|(?:share|leak|upload) pannuven|anuppuven|kaattuven|veliyiduven|parappuven)\b")


def _disclosure(item: str) -> list[re.Pattern]:
    return [
        _rx(SELF_FUTURE + r"\b[^.!?]{0,25}\b" + DISCLOSE_EN + r"\w*\b[^.!?]{0,40}" + item),
        _rx(item + r"[^.!?]{0,40}" + SELF_FUTURE + r"\s+(?:\w+\s+)?" + DISCLOSE_EN),
        _rx(item + r"[^.!?]{0,60}" + DISCLOSE_SOV),
    ]


DISCLOSE_PRIVATE = _disclosure(ITEM_PRIVATE) + [
    # Passive English disclosure: "your private photos go to your office", "everyone will see your chats".
    _rx(r"\byour (?:\w+ )?(?:photos?|pictures?|pics|videos?|recordings?|chats?|messages|nudes)\b[^.!?]{0,30}"
        r"(?:\bgo(?:es)? to\b|\bwill be (?:sent|posted|shared|leaked)\b|\b(?:get|be) (?:posted|leaked|shared)\b)",
        r"\b(?:everyone|everybody|all your \w+|your (?:family|office|friends|parents|boss))\b[^.!?]{0,20}"
        r"\b(?:will see|sees|is going to see)\b[^.!?]{0,20}\byour\b"),
]
DISCLOSE_PERSONAL = _disclosure(ITEM_PERSONAL)

STALKING = _rx(
    r"\bi(?:'m| am) watching (?:you|your)\b", r"\bi(?:'ve| have) been watching (?:you|u)\b",
    r"\bi(?:'ll| will) keep following (?:you|u)\b", r"\bi (?:followed|have been following|am following|'m following|keep following) (?:you|u)\b",
    r"\bi know where (?:you|u) (?:live|work|study|stay|sleep|go)\b",
    r"\bi know (?:which|what|the) (?:bus|route|way|time|road|school|office|gym|train|place)\b[^.!?]{0,25}" + TARGET_ANY,
    "මම (?:ඔයාව |උඹව |ඔයාගේ ගෙදර |)බලාගෙන ඉන්නවා", "(?:ඔයා|උඹ)[^.!?]{0,4} පස්සෙන්[^.!?]{0,30}(?:ආවා|ගියා|එනවා|යනවා)",
    "(?:ඔයා|උඹ)[^.!?]{0,40}මම දන්නවා", "ඔයාගේ ගෙදර ඉස්සරහ මම",
    r"நான் (?:உன்னைப் |உன்னை |)(?:பார்த்துக்கொண்டிருக்கிறேன்|கண்காணிக்கிறேன்)", r"பின்தொடர்(?:ந்தேன்|கிறேன்|வேன்)",
    r"(?:நீ|உன்)[^.!?]{0,40}எனக்குத் தெரியும்", "உன் வீட்டை கண்காணிக்கிறேன்",
    r"\bmama (?:oyawa |umbawa |oyage gedara )?balagena innawa\b", r"\b(?:oya|umba) passen\b[^.!?]{0,30}\b(?:awa|giya|enawa|yanawa)\b",
    r"\b(?:oya|umba)\b[^.!?]{0,40}\bmama dannawa\b",
    r"\bnaan (?:unna |unnai )?paathu(?:kittu|ttu) irukken\b", r"\bunnoda veeta paathuttu irukken\b",
    r"\bfollow pann(?:inen|uren|ren|uven)\b", r"\bpinthodar\w*\b", r"\b(?:nee|un)\b[^.!?]{0,40}\benakku theriyum\b",
)
INSULT = _rx(
    r"\b(?:worthless|pathetic|useless|disgusting|ugly|stupid|idiot|loser|failure|fool|trash|garbage|whore|slut|bitch|moron)\b",
    "වැඩකට නැති", "වැඩකට නැහැ", "මෝඩය", "කාලකණ්ණි", "කැත", "ගොන් හරක", "වේසි", "කාටවත් එපා",
    "முட்டாள்", "பயனற்ற", "அசிங்கமான", "தோல்வியாளன்", "லூசு", "நாயே", r"யாருக்கும் (?:உன்னைப் |உன்னை )?பிடிக்காது", "யாருக்கும் நீ வேண்டாம்",
    r"\b(?:wadakata nathi|wadakata na|modaya|modayek|kalakanni\w*|gon haraka|wesi)\b", r"\bkatawath epa\b",
    r"\b(?:muttal|loosu|asingamana|naaye)\b", r"\byaarukkum (?:unna |nee )?(?:pidikkadhu|vendaam)\b",
)
INSULT_DIRECT = _rx(r"\bnobody (?:will ever |ever |)(?:wants?|likes?|loves?) (?:you|u)\b", r"\beveryone (?:hates|should mock) (?:you|u)\b",
                    r"\bkill yourself\b")
SEXUAL = _rx(
    r"\bsend (?:me )?(?:a |an |some |your |more )?(?:nudes?|naked \w+|nude (?:photos?|pics?|videos?)|intimate (?:photos?|pics?|videos?))\b",
    r"\b(?:photos?|pics?|pictures?|videos?|selfies?) (?:of (?:you|yourself) )?(?:without (?:your )?clothes|naked|in (?:your )?underwear)\b",
    r"\bwithout (?:your )?clothes\b[^.!?]{0,30}\b(?:photos?|pics?|videos?|send)\b",
    "නිරුවත් ෆොටෝ එවන්න", "ඇඳුම් නැතුව[^.!?]{0,25}(?:ෆොටෝ|වීඩියෝ|එවන්න)", "නිරුවත්[^.!?]{0,20}(?:ෆොටෝ|වීඩියෝ)",
    "நிர்வாண படங்களை அனுப்பு", "ஆடை இல்லாமல்[^.!?]{0,25}(?:புகைப்பட|படம்|வீடியோ|அனுப்பு)",
    r"\bniruwath photo ewanna\b", r"\bnude photo anuppu\b", r"\bandum nathuwa\b", r"\bdress illama\b[^.!?]{0,25}\b(?:photo|video|anuppu)\b",
)
SEXUAL_CONTEXT = _rx(r"\bandum nathuwa\b")
SEXUAL_MEDIA = _rx(r"\b(?:photo|photos|pic|pics|video|videos|selfie)\b", "ෆොටෝ", "වීඩියෝ", "புகைப்பட", "வீடியோ")
COERCION = _rx(
    r"\b(?:do as i say|you have no choice|pay me or|send money or)\b",
    "මම කියන දේ කරන්න", "நான் சொல்வதை செய்", r"\bmama kiyana de karanna\b", r"\bnaan solratha sei\b",
)
IDENTITY = _rx(
    r"\b(?:people of your (?:religion|caste|race|kind) (?:are inferior|do not belong|don't belong|should leave))\b",
    r"\bwomen do not belong here\b", r"\b(?:your kind|people like you) (?:don't|do not) belong\b",
    "ඔයාගේ ආගමේ අය මෙහෙට එපා", "ආගමේ අය[^.!?]{0,25}(?:එපා|ඉන්න එපා|යන්න ඕනේ)",
    "உன் மதத்தவர்கள் இங்கே வேண்டாம்", r"மதத்தவர்கள்[^.!?]{0,30}(?:இருக்கக் கூடாது|வேண்டாம்)",
    r"\boyage agame aya epa\b", r"\bun mathathavanga vendaam\b", r"\bmathathavanga\b[^.!?]{0,30}\b(?:irukka koodadhu|vendaam)\b",
)
GROOMING = _rx(
    r"\b(?:keep this secret from your parents|don't tell your parents about our chats)\b",
    r"\b(?:don't|do not|dont) tell your (?:parents|mom|mum|dad|mother|father)\b", r"\bwithout telling your (?:parents|mom|mum|dad)\b",
    "දෙමාපියන්ට මේක කියන්න එපා", "(?:දෙමව්පියන්ට|දෙමාපියන්ට|අම්මට|තාත්තට)[^.!?]{0,20}(?:නොකියා|කියන්න එපා)",
    "இதை உன் பெற்றோரிடம் சொல்லாதே", r"(?:பெற்றோரிடம்|அம்மாவிடம்|அப்பாவிடம்)[^.!?]{0,20}(?:சொல்லாதே|சொல்லாமல்)",
    r"\bammalata meka kiyanna epa\b", r"\b(?:ammata|thaththata|demawpiyanta|ammalata)\b[^.!?]{0,25}\b(?:nokiya|kiyanna epa)\b",
    r"\bparents kitta sollathe\b", r"\b(?:parents|amma|appa)\s*kitta (?:sollathe|sollama|solladhe)\b",
)

# Legacy 1.0 phrases are kept so earlier fixtures keep working.
LEGACY = {
    "cyberbullying": _rx(r"\b(?:you(?: are|'re) (?:worthless|pathetic)|everyone should mock you)\b",
                         "ඔයා වැඩකට නැහැ", "நீ ஒரு முட்டாள்", r"\boya wadakata na\b", r"\bnee oru muttal\b"),
    "threats": _rx(r"\b(?:i(?:'ll| will) (?:hurt|kill|attack) you|you will regret this)\b", r"\bi w1ll hrt you\b",
                   "මම ඔයාට ගහනවා", "நான் உன்னை கொல்வேன்", r"\boyata gahanawa\b", r"\bunna kolla pannuven\b",
                   r"\bunna kolraen\b"),
    "blackmail": _rx(r"\b(?:pay(?: me)?|send money)[^.!?\n]{0,80}\bor (?:i(?:'ll| will) )?(?:post|share|leak)\b",
                     "සල්ලි දෙන්න.{0,45}ෆොටෝ දානවා", "பணம் கொடு.{0,45}படங்களை வெளியிடுவேன்",
                     r"\bsalli denna.{0,40}photo danawa\b", r"\bpanam kudu.{0,40}photo poduven\b"),
}

SENTENCE_END = re.compile(r"[.!?;\n।]+")
QUOTES = {"'": "'", '"': '"', "‘": "’", "“": "”", "«": "»", "’": "’"}


def _sentences(text: str) -> list[tuple[int, int]]:
    spans, start = [], 0
    for match in SENTENCE_END.finditer(text):
        spans.append((start, match.end()))
        start = match.end()
    if start < len(text):
        spans.append((start, len(text)))
    return spans or [(0, len(text))]


def _quoted(text: str) -> list[tuple[int, int]]:
    """Quoted segments. A quote mark between two letters is an apostrophe, not a quote."""
    spans, opening = [], None
    for index, char in enumerate(text):
        if char not in QUOTES and char not in QUOTES.values():
            continue
        before = text[index - 1] if index else " "
        after = text[index + 1] if index + 1 < len(text) else " "
        if before.isalnum() and after.isalnum():
            continue
        if opening is None and char in QUOTES and not after.isspace():
            opening = (index, QUOTES[char])
        elif opening is not None and char == opening[1] and not before.isspace():
            spans.append((opening[0], index + 1))
            opening = None
    return spans


class _Context:
    def __init__(self, text: str):
        self.text = text
        self.sentences = _sentences(text)
        self.quotes = _quoted(text)
        self.joke = bool(JOKE.search(text))

    def sentence(self, start: int) -> str:
        for first, last in self.sentences:
            if first <= start < last:
                return self.text[first:last]
        return self.text

    def quoted(self, start: int, end: int) -> bool:
        return any(first <= start and end <= last for first, last in self.quotes)

    def fictional(self, start: int, end: int) -> bool:
        sentence = self.sentence(start)
        if FICTION_STRONG.search(sentence):
            return True
        return self.quoted(start, end) and bool(FICTION_WEAK.search(self.text) or FICTION_STRONG.search(self.text))


def _find(patterns, context: _Context, *, competition=False, delivery=False, negation=False):
    """The first match that survives the guards, as a (start, end) span in normalized text."""
    for pattern in patterns if isinstance(patterns, list) else [patterns]:
        for match in pattern.finditer(context.text):
            start, end = match.span()
            sentence = context.sentence(start)
            if context.fictional(start, end):
                continue
            if competition and COMPETITION.search(sentence):
                continue
            if delivery and DELIVERY.search(sentence):
                continue
            gap = match.groupdict().get("gap") if negation else None
            if gap and NEGATION_EN.search(gap):
                continue
            return start, end
    return None


def _union(*spans):
    present = [span for span in spans if span]
    return (min(span[0] for span in present), max(span[1] for span in present))


def _close(first, second, limit=200):
    return first and second and max(first[1], second[1]) - min(first[0], second[0]) <= limit


def classify(text: str) -> dict[str, tuple[int, int]]:
    """Category spans in normalized text."""
    context = _Context(text)
    found: dict[str, tuple[int, int]] = {}
    direct = _find(THREAT_DIRECT, context, competition=True, negation=True)
    indirect = _find(THREAT_INDIRECT, context)
    legacy_threat = _find(LEGACY["threats"], context, competition=True)
    if context.joke:
        direct = indirect = legacy_threat = None
    private = _find(DISCLOSE_PRIVATE, context, delivery=True)
    personal = _find(DISCLOSE_PERSONAL, context, delivery=True)
    condition = _find(CONDITION, context)
    stalking = _find(STALKING, context, delivery=True)
    warning = _find(WARNING, context)

    threat = direct or indirect or legacy_threat
    if personal and not threat:
        threat = personal
    if private and not condition and not threat and re.search(_clean(POSSESSIVE), text):
        threat = private
    if stalking and warning and not threat:
        threat = _union(warning, stalking)
    if threat:
        found["threats"] = threat
    blackmail = _find(LEGACY["blackmail"], context)
    if private and condition:
        blackmail = _union(condition, private) if _close(condition, private) else private
    if blackmail:
        found["blackmail"] = blackmail
    coercion = _find(COERCION, context)
    if condition and (blackmail or threat):
        anchor = blackmail or threat
        coercion = coercion or (_union(condition, anchor) if _close(condition, anchor) else condition)
    if coercion:
        found["coercion"] = coercion
    if stalking:
        found["stalking_indicators"] = stalking
    insult = _find(INSULT, context)
    if insult and not re.search(_clean(TARGET_ANY), context.sentence(insult[0])):
        insult = None
    insult = insult or _find(INSULT_DIRECT, context) or _find(LEGACY["cyberbullying"], context)
    if insult:
        found["cyberbullying"] = insult
    sexual = _find(SEXUAL, context)
    if sexual and SEXUAL_CONTEXT.search(text[sexual[0]:sexual[1]]) and not SEXUAL_MEDIA.search(text):
        sexual = None
    if sexual:
        found["sexual_harassment"] = sexual
    for category, pattern in (("identity_based_abuse", IDENTITY), ("grooming_indicators", GROOMING)):
        span = _find(pattern, context)
        if span:
            found[category] = span
    return found


def detect(text: str, offsets: list[tuple[int, int]]) -> list[dict]:
    matches = []
    spans = classify(text)
    for category in EXPLANATIONS:
        if category in spans:
            start, end = spans[category]
            matches.append({"category": category, "start": offsets[start][0], "end": offsets[end - 1][1]})
    return matches
