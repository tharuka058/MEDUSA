"""Curated official links checked on 4 December 2026."""

VERIFIED = "2026-12-04"


def entry(slug, kind, name, source, url, explanation, limitations, *, jurisdiction="Sri Lanka"):
    return dict(slug=slug, kind=kind, name=name, source=source, url=url,
                jurisdiction=jurisdiction, last_verified=VERIFIED, status="verified",
                explanation=explanation, limitations=limitations)


META = "https://en-gb.facebook.com/business/learn/lessons/scammer-protection"
PLATFORM = "Platform rules and available menus vary. A report may lead to a review; removal is discretionary."
DIRECTORY = (
    entry("emergency", "support", "Police emergency service", "Sri Lanka Police", "https://www.police.lk/?page_id=1334",
          "Sri Lanka Police lists 119 for police emergencies.",
          "Use the emergency service for immediate danger."),
    entry("cert", "support", "Sri Lanka CERT", "Sri Lanka CERT", "https://cert.gov.lk/report_incident",
          "Use the official incident reporting page for cyber incidents. CERT lists 101 for urgent cyber assistance.",
          "Contact local emergency services if there is immediate physical danger."),
    entry("police", "support", "Women and Children Bureau", "Sri Lanka Police", "https://www.police.lk/?page_id=1879",
          "The Bureau lists 109 for complaints concerning abuse of women and children.",
          "Use the official page for reporting options and current availability."),
    entry("women-support", "support", "Women’s Helpline", "Ministry of Women and Child Affairs",
          "https://www.childwomenmin.gov.lk/index/sector/national-committee-on-women/en",
          "The National Committee on Women operates the toll-free 1938 women’s helpline.",
          "The police emergency service is a separate channel for immediate danger."),
    entry("telligp", "reporting", "Tell IGP complaints service", "Sri Lanka Police",
          "https://telligp.police.lk/Info/Info-English-TellIGP.pdf",
          "The police instructions describe how to lodge a complaint through Tell IGP.",
          "Check the official instructions before sharing identifying details or files."),
    entry("computer-crime", "law", "Computer Crime Act No. 24 of 2007", "Parliament of Sri Lanka",
          "https://www.parliament.lk/en/business-of-parliament/act-details/G4684",
          "The Act concerns computer-related offences, including certain unauthorized access.",
          "A harassment report alone cannot establish an offence under the Act."),
    entry("data-protection", "law", "Personal data protection", "Data Protection Authority of Sri Lanka",
          "https://www.dpa.gov.lk/Background",
          "The Authority describes staged commencement of the Personal Data Protection Act. Consult its update before relying on a commencement date.",
          "Whether a privacy disclosure falls within the Act depends on the circumstances and applicable provisions."),
    entry("preservation", "reporting", "Preserve records before reporting", "Sri Lanka CERT",
          "https://cert.gov.lk/report_incident",
          "If safe, preserve original files, message dates, URLs, and account identifiers. Use a minimized copy for sharing.",
          "These are practical steps. A hash describes file integrity and does not establish authenticity or admissibility."),
    entry("facebook", "platform", "Facebook", "Meta", META,
          "Use the profile reporting menu for suspected impersonation. Report the individual post or message for harassment, threats, or privacy concerns. Identify the specific item when asking for removal.",
          PLATFORM, jurisdiction="Platform policy"),
    entry("instagram", "platform", "Instagram", "Meta", META,
          "Report a profile for suspected impersonation. Use the report menu on the relevant post, story, or direct message for harassment, threats, or private disclosures.",
          PLATFORM, jurisdiction="Platform policy"),
    entry("whatsapp", "platform", "WhatsApp", "WhatsApp Help Center",
          "https://faq.whatsapp.com/1142481766359885/",
          "Use the contact or chat reporting options for abusive or threatening messages. Review the prompt before sending because reporting can share recent messages with WhatsApp.",
          "Blocking and reporting have separate effects. Reporting does not remove copies on other devices.",
          jurisdiction="Platform policy"),
    entry("tiktok", "platform", "TikTok", "TikTok Help Center",
          "https://support.tiktok.com/en/safety-hc/report-a-problem",
          "Choose the account reporting path for impersonation or the relevant post, comment, or direct message path for harmful content.",
          PLATFORM, jurisdiction="Platform policy"),
    entry("telegram", "platform", "Telegram", "Telegram FAQ", "https://www.telegram.org/faq",
          "Use the in-app Report action on relevant content where available. The official FAQ describes how to report public content for moderation.",
          "Available actions differ for private messages and public channels. Review what is shared before submitting.",
          jurisdiction="Platform policy"),
)

# Draft Sinhala and Tamil text: name, explanation, limitations. Pending native-speaker review.
# Source names stay as the organisations publish them, and links point to their official pages.
SI_PLATFORM = "වේදිකා නීති සහ ලබා ගත හැකි මෙනු වෙනස් වේ. වාර්තාවක් සමාලෝචනයකට තුඩු දිය හැකි නමුත් ඉවත් කිරීම වේදිකාවේ අභිමතය මතය."
TA_PLATFORM = "தளங்களின் விதிகளும் கிடைக்கும் மெனுக்களும் மாறுபடும். புகார் மதிப்பாய்வுக்கு வழிவகுக்கலாம்; நீக்குவது தளத்தின் விருப்பத்துக்குரியது."
TRANSLATIONS = {
    "emergency": {
        "si": ("පොලිස් හදිසි සේවාව", "පොලිස් හදිසි අවස්ථා සඳහා ශ්‍රී ලංකා පොලිසිය 119 අංකය ලබා දී ඇත.",
               "ක්ෂණික අනතුරක් ඇත්නම් හදිසි සේවාව භාවිත කරන්න."),
        "ta": ("காவல்துறை அவசர சேவை", "காவல்துறை அவசர நிலைகளுக்கு இலங்கை காவல்துறை 119 என்ற எண்ணைக் குறிப்பிடுகிறது.",
               "உடனடி ஆபத்து இருந்தால் அவசர சேவையைப் பயன்படுத்துங்கள்."),
    },
    "cert": {
        "si": ("ශ්‍රී ලංකා CERT", "සයිබර් සිදුවීම් සඳහා නිල සිදුවීම් වාර්තා කිරීමේ පිටුව භාවිත කරන්න. හදිසි සයිබර් සහාය සඳහා CERT 101 අංකය ලබා දී ඇත.",
               "ක්ෂණික ශාරීරික අනතුරක් ඇත්නම් ප්‍රදේශයේ හදිසි සේවා අමතන්න."),
        "ta": ("இலங்கை CERT", "இணையச் சம்பவங்களுக்கு அதிகாரப்பூர்வ சம்பவப் புகார் பக்கத்தைப் பயன்படுத்துங்கள். அவசர இணைய உதவிக்கு CERT 101 என்ற எண்ணைக் குறிப்பிடுகிறது.",
               "உடனடி உடல் ஆபத்து இருந்தால் உள்ளூர் அவசர சேவைகளைத் தொடர்புகொள்ளுங்கள்."),
    },
    "police": {
        "si": ("කාන්තා හා ළමා කාර්යාංශය", "කාන්තාවන්ට හා ළමයින්ට එරෙහි අපයෝජන පිළිබඳ පැමිණිලි සඳහා කාර්යාංශය 109 අංකය ලබා දී ඇත.",
               "වාර්තා කිරීමේ විකල්ප සහ වත්මන් ලබා ගත හැකි බව සඳහා නිල පිටුව බලන්න."),
        "ta": ("பெண்கள் மற்றும் சிறுவர் பணியகம்", "பெண்கள் மற்றும் சிறுவர்களுக்கு எதிரான துஷ்பிரயோகம் தொடர்பான முறைப்பாடுகளுக்கு பணியகம் 109 என்ற எண்ணைக் குறிப்பிடுகிறது.",
               "புகார் வழிகளுக்கும் தற்போதைய சேவை நேரத்துக்கும் அதிகாரப்பூர்வ பக்கத்தைப் பாருங்கள்."),
    },
    "women-support": {
        "si": ("කාන්තා උපකාරක දුරකථන සේවය", "කාන්තා ජාතික කමිටුව ගාස්තු රහිත 1938 කාන්තා උපකාරක දුරකථන සේවය පවත්වාගෙන යයි.",
               "ක්ෂණික අනතුරක් සඳහා පොලිස් හදිසි සේවාව වෙනම මාර්ගයකි."),
        "ta": ("பெண்கள் உதவி இணைப்பு", "பெண்களுக்கான தேசியக் குழு கட்டணமில்லா 1938 பெண்கள் உதவி இணைப்பை நடத்துகிறது.",
               "உடனடி ஆபத்துக்கு காவல்துறை அவசர சேவை தனியான வழியாகும்."),
    },
    "telligp": {
        "si": ("Tell IGP පැමිණිලි සේවාව", "Tell IGP හරහා පැමිණිල්ලක් ඉදිරිපත් කරන ආකාරය පොලිස් උපදෙස්වල විස්තර කෙරේ.",
               "හඳුනාගත හැකි තොරතුරු හෝ ගොනු බෙදා ගැනීමට පෙර නිල උපදෙස් පරීක්ෂා කරන්න."),
        "ta": ("Tell IGP முறைப்பாட்டுச் சேவை", "Tell IGP மூலம் முறைப்பாடு செய்வது எப்படி என்பதைக் காவல்துறை அறிவுறுத்தல்கள் விளக்குகின்றன.",
               "அடையாளம் காட்டும் விவரங்களையோ கோப்புகளையோ பகிர்வதற்கு முன் அதிகாரப்பூர்வ அறிவுறுத்தல்களைச் சரிபாருங்கள்."),
    },
    "computer-crime": {
        "si": ("2007 අංක 24 දරන පරිගණක අපරාධ පනත", "මෙම පනත ඇතැම් අනවසර ප්‍රවේශයන් ඇතුළු පරිගණක ආශ්‍රිත වැරදි සම්බන්ධයෙනි.",
               "හිරිහැර වාර්තාවක් පමණක් මෙම පනත යටතේ වරදක් ස්ථාපිත කළ නොහැක."),
        "ta": ("2007 ஆம் ஆண்டின் 24 ஆம் இலக்க கணினிக் குற்றச் சட்டம்", "இச்சட்டம் சில அனுமதியற்ற அணுகல்கள் உட்பட கணினி தொடர்பான குற்றங்களைப் பற்றியது.",
               "தொல்லை பற்றிய புகார் மட்டும் இச்சட்டத்தின் கீழ் ஒரு குற்றத்தை நிறுவ முடியாது."),
    },
    "data-protection": {
        "si": ("පුද්ගලික දත්ත ආරක්ෂාව", "පුද්ගලික දත්ත ආරක්ෂණ පනත අදියර වශයෙන් ක්‍රියාත්මක වන ආකාරය අධිකාරිය විස්තර කරයි. ආරම්භක දිනයක් මත විශ්වාසය තැබීමට පෙර එහි නවතම තොරතුරු බලන්න.",
               "පෞද්ගලිකත්ව හෙළිදරව්වක් පනතට අයත් වන්නේද යන්න තත්ත්වය සහ අදාළ විධිවිධාන මත රඳා පවතී."),
        "ta": ("தனிப்பட்ட தரவுப் பாதுகாப்பு", "தனிப்பட்ட தரவுப் பாதுகாப்புச் சட்டம் கட்டம் கட்டமாக நடைமுறைக்கு வருவதை அதிகாரசபை விளக்குகிறது. ஒரு தொடக்கத் தேதியை நம்புவதற்கு முன் அதன் அண்மைய தகவலைப் பாருங்கள்.",
               "ஒரு தனியுரிமை வெளிப்படுத்தல் இச்சட்டத்துக்குள் வருமா என்பது சூழ்நிலைகளையும் பொருந்தும் விதிகளையும் பொறுத்தது."),
    },
    "preservation": {
        "si": ("වාර්තා කිරීමට පෙර සාක්ෂි සුරකින්න", "ආරක්ෂිත නම් මුල් ගොනු, පණිවිඩ දින, URL සහ ගිණුම් හඳුනාගැනීම් සුරකින්න. බෙදා ගැනීමට අවම තොරතුරු සහිත පිටපතක් භාවිත කරන්න.",
               "මේවා ප්‍රායෝගික පියවරයන්ය. හැෂ් අගයක් ගොනුවේ අඛණ්ඩතාව විස්තර කරන නමුත් එහි සත්‍යතාව හෝ සාක්ෂියක් ලෙස පිළිගැනීම තහවුරු නොකරයි."),
        "ta": ("புகாரளிப்பதற்கு முன் பதிவுகளைப் பாதுகாக்கவும்", "பாதுகாப்பாக இருந்தால் அசல் கோப்புகள், செய்தித் தேதிகள், URL-கள், கணக்கு அடையாளங்கள் ஆகியவற்றைப் பாதுகாக்கவும். பகிர்வதற்குக் குறைந்த தகவல் கொண்ட நகலைப் பயன்படுத்துங்கள்.",
               "இவை நடைமுறைப் படிகள். ஹாஷ் மதிப்பு கோப்பின் ஒருமைப்பாட்டை விவரிக்கிறது; அது நம்பகத்தன்மையையோ ஆதாரமாக ஏற்கப்படுவதையோ நிறுவாது."),
    },
    "facebook": {
        "si": ("Facebook", "අනුකරණයක් යැයි සැක කරන්නේ නම් පැතිකඩේ වාර්තා කිරීමේ මෙනුව භාවිත කරන්න. හිරිහැර, තර්ජන හෝ පෞද්ගලිකත්ව ගැටලු සඳහා අදාළ පළ කිරීම හෝ පණිවිඩය වාර්තා කරන්න. ඉවත් කිරීම ඉල්ලන විට නිශ්චිත අයිතමය සඳහන් කරන්න.",
               SI_PLATFORM),
        "ta": ("Facebook", "ஆள்மாறாட்டம் எனச் சந்தேகித்தால் சுயவிவரத்தின் புகார் மெனுவைப் பயன்படுத்துங்கள். தொல்லை, அச்சுறுத்தல் அல்லது தனியுரிமைக் கவலைகளுக்கு அந்தப் பதிவையோ செய்தியையோ புகாரளியுங்கள். நீக்கக் கோரும்போது குறிப்பிட்ட உருப்படியைக் குறிப்பிடுங்கள்.",
               TA_PLATFORM),
    },
    "instagram": {
        "si": ("Instagram", "අනුකරණයක් යැයි සැක කරන පැතිකඩක් වාර්තා කරන්න. හිරිහැර, තර්ජන හෝ පෞද්ගලික තොරතුරු හෙළි කිරීම් සඳහා අදාළ පළ කිරීමේ, story එකේ හෝ සෘජු පණිවිඩයේ වාර්තා මෙනුව භාවිත කරන්න.",
               SI_PLATFORM),
        "ta": ("Instagram", "ஆள்மாறாட்டம் எனச் சந்தேகிக்கும் சுயவிவரத்தைப் புகாரளியுங்கள். தொல்லை, அச்சுறுத்தல் அல்லது தனிப்பட்ட தகவல் வெளிப்படுத்தலுக்கு தொடர்புடைய பதிவு, ஸ்டோரி அல்லது நேரடிச் செய்தியின் புகார் மெனுவைப் பயன்படுத்துங்கள்.",
               TA_PLATFORM),
    },
    "whatsapp": {
        "si": ("WhatsApp", "අපයෝජනාත්මක හෝ තර්ජනාත්මක පණිවිඩ සඳහා සම්බන්ධතාව හෝ සංවාදය වාර්තා කිරීමේ විකල්ප භාවිත කරන්න. වාර්තා කිරීමෙන් මෑත පණිවිඩ WhatsApp සමඟ බෙදා ගත හැකි බැවින් යැවීමට පෙර විමසුම කියවන්න.",
               "අවහිර කිරීම සහ වාර්තා කිරීම වෙනස් බලපෑම් ඇති කරයි. වාර්තා කිරීමෙන් වෙනත් උපාංගවල ඇති පිටපත් ඉවත් නොවේ."),
        "ta": ("WhatsApp", "துஷ்பிரயோக அல்லது அச்சுறுத்தல் செய்திகளுக்குத் தொடர்பு அல்லது அரட்டைப் புகார் விருப்பங்களைப் பயன்படுத்துங்கள். புகாரளிப்பது அண்மைய செய்திகளை WhatsApp உடன் பகிரக்கூடும் என்பதால் அனுப்பும் முன் அறிவிப்பைப் படியுங்கள்.",
               "தடுப்பதும் புகாரளிப்பதும் வெவ்வேறு விளைவுகளைக் கொண்டவை. புகாரளிப்பது மற்ற சாதனங்களில் உள்ள நகல்களை நீக்காது."),
    },
    "tiktok": {
        "si": ("TikTok", "අනුකරණය සඳහා ගිණුම වාර්තා කිරීමේ මාර්ගය තෝරන්න. හානිකර අන්තර්ගතය සඳහා අදාළ පළ කිරීම, අදහස හෝ සෘජු පණිවිඩය වාර්තා කිරීමේ මාර්ගය තෝරන්න.",
               SI_PLATFORM),
        "ta": ("TikTok", "ஆள்மாறாட்டத்துக்குக் கணக்குப் புகார் வழியையும், தீங்கான உள்ளடக்கத்துக்குத் தொடர்புடைய பதிவு, கருத்து அல்லது நேரடிச் செய்திப் புகார் வழியையும் தேர்ந்தெடுங்கள்.",
               TA_PLATFORM),
    },
    "telegram": {
        "si": ("Telegram", "ලබා ගත හැකි තැන්වල අදාළ අන්තර්ගතය මත යෙදුම තුළ ඇති Report ක්‍රියාව භාවිත කරන්න. මධ්‍යස්ථ කිරීම සඳහා ප්‍රසිද්ධ අන්තර්ගතය වාර්තා කරන ආකාරය නිල FAQ හි විස්තර කෙරේ.",
               "පෞද්ගලික පණිවිඩ සහ ප්‍රසිද්ධ නාලිකා සඳහා ලබා ගත හැකි ක්‍රියා වෙනස් වේ. ඉදිරිපත් කිරීමට පෙර බෙදා ගන්නා දේ පරීක්ෂා කරන්න."),
        "ta": ("Telegram", "கிடைக்கும் இடங்களில் தொடர்புடைய உள்ளடக்கத்தில் செயலியிலுள்ள Report செயலைப் பயன்படுத்துங்கள். பொது உள்ளடக்கத்தை மதிப்பாய்வுக்குப் புகாரளிப்பது எப்படி என்பதை அதிகாரப்பூர்வ FAQ விளக்குகிறது.",
               "தனிப்பட்ட செய்திகளுக்கும் பொதுச் சேனல்களுக்கும் கிடைக்கும் செயல்கள் வேறுபடும். சமர்ப்பிக்கும் முன் பகிரப்படுவதைச் சரிபாருங்கள்."),
    },
}
JURISDICTIONS = {
    "Sri Lanka": {"si": "ශ්‍රී ලංකාව", "ta": "இலங்கை"},
    "Platform policy": {"si": "වේදිකා ප්‍රතිපත්තිය", "ta": "தளக் கொள்கை"},
}


def translation_status(language):
    return "source" if language == "en" else "pending_native_review"


def directory(language="en"):
    """The directory in one language. Sinhala and Tamil are drafts; URLs, sources and dates never change."""
    rows = []
    for row in DIRECTORY:
        item = dict(row, language=language, translation_status=translation_status(language))
        if language != "en":
            item["name"], item["explanation"], item["limitations"] = TRANSLATIONS[row["slug"]][language]
            item["jurisdiction"] = JURISDICTIONS[row["jurisdiction"]][language]
        rows.append(item)
    return rows
