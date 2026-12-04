"""Versioned, fictional safety lessons and stable quiz answer keys."""

VERSION = "academy-v1"
# Title, objective, explanation, fictional scenario, recommended action, tempting shortcut.
LESSONS = {
    "harassment": {
        "en": ("Online harassment", "Recognize repeated unwanted contact.", "Unwanted contact can continue across accounts. Choose a response that feels safe and keep any context you might need.", "A fictional book club member receives repeated messages after asking for a pause.", "Mute the messages and decide whether to preserve or report them.", "Reply publicly with the sender's contact details."),
        "si": ("මාර්ගගත හිරිහැර", "නැවත නැවත සිදුවන අනවශ්‍ය සම්බන්ධතා හඳුනා ගන්න.", "අනවශ්‍ය පණිවිඩ ගිණුම් කිහිපයකින් එන්න පුළුවන්. ඔබට ආරක්ෂිත යැයි සිතෙන ප්‍රතිචාරයක් තෝරන්න.", "කල්පිත පොත් සමාජයක සාමාජිකයෙකු නවත්වන්නැයි කී පසුවත් පණිවිඩ ලබයි.", "පණිවිඩ නිහඬ කර ඒවා තබා ගැනීම හෝ වාර්තා කිරීම සලකා බලන්න.", "යවන්නාගේ සම්බන්ධතා තොරතුරු ප්‍රසිද්ධ කරන්න."),
        "ta": ("இணையத் தொல்லை", "தொடர்ந்து வரும் வேண்டாத தொடர்பை அடையாளம் காணுங்கள்.", "வேண்டாத செய்திகள் பல கணக்குகளிலிருந்து வரலாம். உங்களுக்குப் பாதுகாப்பாகத் தோன்றும் வழியைத் தேர்ந்தெடுங்கள்.", "ஒரு கற்பனைப் புத்தகக் குழு உறுப்பினர் நிறுத்தச் சொன்ன பிறகும் செய்திகள் பெறுகிறார்.", "அறிவிப்புகளை அமைதிப்படுத்தி, செய்திகளைச் சேமிக்கவோ புகாரளிக்கவோ யோசியுங்கள்.", "அனுப்புநரின் தொடர்பு விவரங்களைப் பொதுவில் வெளியிடுங்கள்."),
    },
    "privacy": {
        "en": ("Digital privacy", "Choose who can see profile information.", "Public profile information can be copied. Review visibility, tags and search settings from a trusted device.", "A fictional volunteer sees a personal phone number on a public profile.", "Remove the number from the public profile if safe.", "Add a home address so visitors can verify the number."),
        "si": ("ඩිජිටල් පෞද්ගලිකත්වය", "පැතිකඩ තොරතුරු දැකිය හැක්කේ කාටදැයි තෝරන්න.", "ප්‍රසිද්ධ පැතිකඩ තොරතුරු පිටපත් කළ හැක. විශ්වාසදායක උපාංගයකින් පෙනීමේ සැකසුම් බලන්න.", "කල්පිත ස්වේච්ඡා සේවකයෙක් ප්‍රසිද්ධ පැතිකඩක පෞද්ගලික අංකයක් දකියි.", "ආරක්ෂිත නම් අංකය ප්‍රසිද්ධ පැතිකඩෙන් ඉවත් කරන්න.", "අංකය තහවුරු කිරීමට නිවසේ ලිපිනයත් එක් කරන්න."),
        "ta": ("டிஜிட்டல் தனியுரிமை", "சுயவிவரத்தை யார் பார்க்கலாம் என்பதைத் தேர்ந்தெடுங்கள்.", "பொதுச் சுயவிவரத்தை நகலெடுக்கலாம். நம்பகமான சாதனத்தில் பார்வை மற்றும் குறியிடல் அமைப்புகளைப் பாருங்கள்.", "ஒரு கற்பனைத் தன்னார்வலர் பொதுச் சுயவிவரத்தில் தனிப்பட்ட தொலைபேசி எண்ணைப் பார்க்கிறார்.", "பாதுகாப்பாக இருந்தால் எண்ணைப் பொதுச் சுயவிவரத்திலிருந்து நீக்குங்கள்.", "எண்ணை உறுதிப்படுத்த வீட்டு முகவரியையும் சேருங்கள்."),
    },
    "passwords": {
        "en": ("Passwords and MFA", "Use distinct passwords and another sign-in factor.", "A password manager can create unique passwords. Set up multi-factor authentication and keep recovery codes somewhere private.", "A fictional music group learns that a password was reused on two services.", "Change the reused passwords and enable MFA.", "Share a one-time code in the group chat."),
        "si": ("මුරපද සහ බහු සාධක සත්‍යාපනය", "වෙනස් මුරපද හා අමතර පිවිසුම් සාධකයක් භාවිත කරන්න.", "මුරපද කළමනාකරුවෙකුට වෙනස් මුරපද සෑදිය හැක. ප්‍රතිසාධන කේත පෞද්ගලිකව තබන්න.", "කල්පිත සංගීත කණ්ඩායමක් සේවා දෙකක එකම මුරපදය යොදා ඇති බව දැනගනී.", "නැවත භාවිත කළ මුරපද වෙනස් කර බහු සාධක සත්‍යාපනය සක්‍රිය කරන්න.", "එක් වරක් භාවිත කරන කේතයක් කණ්ඩායම් සංවාදයට යවන්න."),
        "ta": ("கடவுச்சொற்களும் MFA-வும்", "தனித்துவமான கடவுச்சொற்களையும் கூடுதல் உள்நுழைவு காரணியையும் பயன்படுத்துங்கள்.", "கடவுச்சொல் மேலாளர் தனித்துவமான கடவுச்சொற்களை உருவாக்க உதவும். மீட்புக் குறியீடுகளைத் தனியாக வைத்திருங்கள்.", "ஒரு கற்பனை இசைக் குழு இரண்டு சேவைகளில் ஒரே கடவுச்சொல் பயன்படுத்தப்பட்டதை அறிகிறது.", "மீண்டும் பயன்படுத்திய கடவுச்சொற்களை மாற்றி MFA-வை இயக்குங்கள்.", "ஒருமுறை பயன்படும் குறியீட்டைக் குழு அரட்டையில் பகிருங்கள்."),
    },
    "phishing": {
        "en": ("Phishing and social engineering", "Check unusual requests through a trusted channel.", "Urgency, payment requests and requests for sign-in codes can be warning signs. Open the service separately before entering credentials.", "A fictional courier text asks for a sign-in code to release a parcel.", "Open the courier's official service separately to check.", "Enter the code from the message immediately."),
        "si": ("වංචාකාරී පණිවිඩ", "අසාමාන්‍ය ඉල්ලීම් විශ්වාසදායක මාර්ගයකින් පරීක්ෂා කරන්න.", "හදිසි මුදල් හෝ පිවිසුම් කේත ඉල්ලීම් අනතුරු ඇඟවීම් විය හැක. සේවාවේ නිල පිටුව වෙනම විවෘත කරන්න.", "කල්පිත බෙදාහැරීමේ පණිවිඩයක් පාර්සලයක් සඳහා පිවිසුම් කේතයක් ඉල්ලයි.", "නිල බෙදාහැරීමේ සේවාව වෙනම විවෘත කර පරීක්ෂා කරන්න.", "පණිවිඩයෙන් ඉල්ලූ කේතය වහා ඇතුළත් කරන්න."),
        "ta": ("மோசடிச் செய்திகள்", "வழக்கத்திற்கு மாறான கோரிக்கைகளை நம்பகமான வழியில் சரிபாருங்கள்.", "அவசரப் பணம் அல்லது உள்நுழைவுக் குறியீடு கேட்பது எச்சரிக்கையாக இருக்கலாம். அதிகாரப்பூர்வ சேவையைத் தனியாகத் திறக்கவும்.", "ஒரு கற்பனை விநியோகச் செய்தி பார்சலைப் பெற உள்நுழைவுக் குறியீடு கேட்கிறது.", "அதிகாரப்பூர்வ விநியோகச் சேவையைத் தனியாகத் திறந்து பாருங்கள்.", "கேட்கப்பட்ட குறியீட்டை உடனே உள்ளிடுங்கள்."),
    },
    "impersonation": {
        "en": ("Fake profiles and impersonation", "Verify a request without guessing who runs the account.", "Names and pictures can be reused. Confirm unusual requests through a channel you already trust.", "A fictional club account with an unfamiliar username asks for a transfer.", "Ask the club through its known contact channel.", "Name an operator based only on the profile photograph."),
        "si": ("ව්‍යාජ පැතිකඩ සහ අනුකරණය", "ගිණුම පාලනය කරන්නේ කවුදැයි අනුමාන නොකර ඉල්ලීම තහවුරු කරන්න.", "නම් සහ ඡායාරූප නැවත භාවිත කළ හැක. දැනටමත් විශ්වාස කරන මාර්ගයක් භාවිත කරන්න.", "නුහුරු නමකින් ඇති කල්පිත සමාජ ගිණුමක් මුදල් ඉල්ලයි.", "හුරු සම්බන්ධතා මාර්ගයෙන් සමාජයෙන් විමසන්න.", "ඡායාරූපය පමණක් බලා ගිණුම පාලනය කරන අය නම් කරන්න."),
        "ta": ("போலிச் சுயவிவரங்களும் ஆள்மாறாட்டமும்", "கணக்கை யார் நடத்துகிறார் என்று ஊகிக்காமல் கோரிக்கையைச் சரிபாருங்கள்.", "பெயர்களும் படங்களும் மீண்டும் பயன்படுத்தப்படலாம். ஏற்கெனவே நம்பும் வழியில் உறுதிப்படுத்துங்கள்.", "அறிமுகமற்ற பெயருள்ள ஒரு கற்பனைக் குழுக் கணக்கு பணம் கேட்கிறது.", "தெரிந்த தொடர்பு வழியில் குழுவிடம் கேளுங்கள்.", "புகைப்படத்தை மட்டும் வைத்து கணக்கை நடத்துபவர் யார் என்று கூறுங்கள்."),
    },
    "deepfakes": {
        "en": ("Deepfake awareness", "Treat model outputs and visual impressions as clues.", "Media can be edited or taken out of context. Check provenance and corroborating sources before drawing conclusions.", "A fictional team receives a surprising clip attributed to a colleague.", "Check the original source through a trusted channel.", "Treat a detector result as definitive proof."),
        "si": ("ඩීප්ෆේක් පිළිබඳ දැනුවත්භාවය", "ආකෘති ප්‍රතිඵල සහ දෘශ්‍ය ලකුණු ඉඟි ලෙස සලකන්න.", "මාධ්‍ය සංස්කරණය කළ හෝ සන්දර්භයෙන් වෙන් කළ හැක. මුල් මූලාශ්‍රය පරීක්ෂා කරන්න.", "කල්පිත කණ්ඩායමකට සගයෙකුගේ යැයි කියන පුදුමදායක වීඩියෝවක් ලැබේ.", "විශ්වාසදායක මාර්ගයකින් මුල් මූලාශ්‍රය පරීක්ෂා කරන්න.", "හඳුනාගැනීමේ ප්‍රතිඵලය අවසන් සාක්ෂියක් ලෙස ගන්න."),
        "ta": ("டீப்ஃபேக் விழிப்புணர்வு", "மாதிரி முடிவுகளையும் காட்சித் தடயங்களையும் குறிப்புகளாகக் கருதுங்கள்.", "ஊடகங்கள் திருத்தப்பட்டிருக்கலாம் அல்லது சூழலிலிருந்து பிரிக்கப்பட்டிருக்கலாம். அசல் மூலத்தைச் சரிபாருங்கள்.", "ஒரு கற்பனைக் குழுவுக்கு சக ஊழியருடையது எனக் கூறப்படும் வியப்பான காணொளி வருகிறது.", "நம்பகமான வழியில் அசல் மூலத்தைச் சரிபாருங்கள்.", "கண்டறியும் கருவியின் முடிவை இறுதி ஆதாரமாக எடுத்துக்கொள்ளுங்கள்."),
    },
    "coercion": {
        "en": ("Grooming and coercion awareness", "Recognize pressure and repeated boundary violations.", "Requests for secrecy or continued pressure after refusal can be concerning. You can pause and ask someone you trust for support.", "A fictional gaming contact keeps asking for a private photo after being told no.", "Pause the conversation and consider talking with someone you trust.", "Send a photo to make the pressure stop."),
        "si": ("බලපෑම් පිළිබඳ දැනුවත්භාවය", "ප්‍රතික්ෂේප කිරීමෙන් පසුත් සිදුවන බලපෑම් හඳුනා ගන්න.", "රහස් තබන්නැයි ඉල්ලීම හෝ දිගටම බල කිරීම සැලකිලිමත් විය යුතු ලකුණු විය හැක.", "කල්පිත ක්‍රීඩා හඳුනන අයෙක් එපා කී පසුවත් පෞද්ගලික ඡායාරූපයක් ඉල්ලයි.", "සංවාදය නවතා විශ්වාස කරන අයෙකු සමඟ කතා කිරීම සලකා බලන්න.", "බලපෑම නවත්වන්න ඡායාරූපය යවන්න."),
        "ta": ("வற்புறுத்தல் விழிப்புணர்வு", "மறுப்புக்குப் பிறகும் தொடரும் அழுத்தத்தை அடையாளம் காணுங்கள்.", "ரகசியம் காக்கச் சொல்வதும் தொடர்ந்து அழுத்துவதும் கவலைக்குரியதாக இருக்கலாம்.", "ஒரு கற்பனை விளையாட்டுத் தொடர்பு மறுத்த பிறகும் தனிப்பட்ட படம் கேட்கிறது.", "உரையாடலை நிறுத்தி, நம்பும் ஒருவரிடம் பேசுவது பற்றி யோசியுங்கள்.", "அழுத்தம் நிற்க வேண்டும் என்பதற்காகப் படத்தை அனுப்புங்கள்."),
    },
    "sharing": {
        "en": ("Safer social sharing", "Review content and location clues before sharing.", "Check backgrounds, tags and embedded photo details. Share a redacted copy with your intended audience and keep the original separate.", "A fictional gardening photo includes a visible home address.", "Redact the address on a copy before sharing.", "Post the original to show that it was unedited."),
        "si": ("ආරක්ෂිත සමාජ බෙදාගැනීම", "බෙදාගැනීමට පෙර පින්තූරය සහ ස්ථාන ඉඟි පරීක්ෂා කරන්න.", "පසුබිම, සලකුණු සහ ඡායාරූපයේ අමතර තොරතුරු බලන්න. මුල් පිටපත වෙනම තබන්න.", "කල්පිත ගෙවත්තක ඡායාරූපයක නිවසේ ලිපිනය පෙනේ.", "බෙදාගැනීමට පෙර පිටපතක ලිපිනය වසන්න.", "සංස්කරණය නොකළ බව පෙන්වීමට මුල් පිටපත පළ කරන්න."),
        "ta": ("பாதுகாப்பான சமூகப் பகிர்வு", "பகிர்வதற்கு முன் படத்தையும் இடக் குறிப்புகளையும் பாருங்கள்.", "பின்னணி, குறிச்சொற்கள், படத்தின் உட்பொதிந்த தகவல்களைச் சரிபாருங்கள். அசலைத் தனியாக வையுங்கள்.", "ஒரு கற்பனைத் தோட்டப் படத்தில் வீட்டு முகவரி தெரிகிறது.", "பகிர்வதற்கு முன் நகலில் முகவரியை மறையுங்கள்.", "திருத்தவில்லை என்பதைக் காட்ட அசலை வெளியிடுங்கள்."),
    },
    "evidence": {
        "en": ("Digital evidence preservation", "Preserve context and keep originals separate.", "If safe, retain original files and note the source and date. Make separate sharing copies and check what they reveal.", "A fictional user wants to share a screenshot without exposing a phone number.", "Keep the original privately and redact a copy.", "Overwrite the only original with the redacted version."),
        "si": ("ඩිජිටල් සාක්ෂි සුරැකීම", "සන්දර්භය සහ මුල් ගොනු වෙනම තබන්න.", "ආරක්ෂිත නම් මුල් ගොනු තබා මූලාශ්‍රය සහ දිනය සටහන් කරන්න.", "කල්පිත පරිශීලකයෙකුට දුරකථන අංකයක් නොපෙන්වා තිර රුවක් බෙදාගැනීමට අවශ්‍යයි.", "මුල් ගොනුව පෞද්ගලිකව තබා පිටපතක අංකය වසන්න.", "එකම මුල් ගොනුව සංස්කරණය කළ පිටපතෙන් ප්‍රතිස්ථාපනය කරන්න."),
        "ta": ("டிஜிட்டல் ஆதாரங்களைப் பாதுகாத்தல்", "சூழலையும் அசல் கோப்புகளையும் தனியாகப் பாதுகாக்கவும்.", "பாதுகாப்பாக இருந்தால் அசல் கோப்புகளை வைத்திருந்து மூலத்தையும் தேதியையும் குறியுங்கள்.", "ஒரு கற்பனைப் பயனர் தொலைபேசி எண்ணை வெளியிடாமல் திரைப்பிடிப்பைப் பகிர விரும்புகிறார்.", "அசலைத் தனியாக வைத்திருந்து நகலில் எண்ணை மறையுங்கள்.", "ஒரே அசல் கோப்பைத் திருத்திய நகலால் மாற்றுங்கள்."),
    },
    "reporting": {
        "en": ("Reporting online abuse", "Choose the appropriate channel and review what you send.", "Platforms offer different paths for accounts, posts and messages. Keep a record of requests and avoid including unnecessary personal information.", "A fictional member finds a post sharing someone’s personal details.", "Choose the platform's official post reporting option and review the submission.", "Repost the content publicly to explain the complaint."),
        "si": ("මාර්ගගත අපයෝජනය වාර්තා කිරීම", "සුදුසු මාර්ගය තෝරා යවන දේ පරීක්ෂා කරන්න.", "ගිණුම්, පළ කිරීම් සහ පණිවිඩ සඳහා වාර්තා කිරීමේ මාර්ග වෙනස් විය හැක.", "කල්පිත සාමාජිකයෙකු වෙනත් අයෙකුගේ පෞද්ගලික තොරතුරු පළ කර ඇති බව දකියි.", "නිල වාර්තා කිරීමේ මාර්ගය භාවිත කර යවන කරුණු සමාලෝචනය කරන්න.", "පැමිණිල්ල විස්තර කිරීමට එම අන්තර්ගතය නැවත ප්‍රසිද්ධ කරන්න."),
        "ta": ("இணையத் துஷ்பிரயோகத்தைப் புகாரளித்தல்", "சரியான வழியைத் தேர்ந்தெடுத்து அனுப்பும் தகவலைப் பாருங்கள்.", "கணக்குகள், பதிவுகள், செய்திகள் ஆகியவற்றுக்கான புகார் வழிகள் மாறலாம்.", "ஒரு கற்பனை உறுப்பினர் ஒருவரின் தனிப்பட்ட விவரங்களை வெளியிடும் பதிவைக் காண்கிறார்.", "அதிகாரப்பூர்வ புகார் வழியைத் தேர்ந்தெடுத்து அனுப்பும் தகவலைச் சரிபாருங்கள்.", "புகாரை விளக்க அந்த உள்ளடக்கத்தை மீண்டும் பொதுவில் வெளியிடுங்கள்."),
    },
    "recovery": {
        "en": ("Digital recovery", "Review access and take account recovery one step at a time.", "Use a trusted device when possible. Review active sessions, recovery settings and shared access. Changes to shared accounts can be noticed.", "A fictional household member sees an unfamiliar session on a shared account.", "Review recent activity from a safer device and plan changes if needed.", "Assume every unfamiliar session proves someone is tracking you."),
        "si": ("ඩිජිටල් ප්‍රතිසාධනය", "ගිණුම් ප්‍රවේශය පියවරෙන් පියවර සමාලෝචනය කරන්න.", "හැකි නම් විශ්වාසදායක උපාංගයක් භාවිත කරන්න. බෙදාගත් ගිණුම් වෙනස් කිරීම අනෙක් අයට පෙනිය හැක.", "කල්පිත පවුලක අයෙකු බෙදාගත් ගිණුමක නුහුරු පිවිසුමක් දකියි.", "වඩා ආරක්ෂිත උපාංගයකින් ක්‍රියාකාරකම් බලා අවශ්‍ය වෙනස්කම් සැලසුම් කරන්න.", "නුහුරු පිවිසුමක් දුටු විට කෙනෙකු ඔබව හඹා යන බව නිගමනය කරන්න."),
        "ta": ("டிஜிட்டல் மீட்பு", "கணக்கு அணுகலைப் படிப்படியாக மதிப்பாய்வு செய்யுங்கள்.", "முடிந்தால் நம்பகமான சாதனத்தைப் பயன்படுத்துங்கள். பகிரப்பட்ட கணக்கின் மாற்றங்களை மற்றவர்கள் கவனிக்கலாம்.", "ஒரு கற்பனைக் குடும்ப உறுப்பினர் பகிரப்பட்ட கணக்கில் அறிமுகமற்ற அமர்வைப் பார்க்கிறார்.", "பாதுகாப்பான சாதனத்தில் அண்மைய செயல்பாட்டைப் பார்த்து தேவையான மாற்றங்களைத் திட்டமிடுங்கள்.", "அறிமுகமற்ற ஒவ்வொரு அமர்வும் கண்காணிப்பை நிரூபிக்கிறது என்று கருதுங்கள்."),
    },
}

QUIZ = {
    "en": ("Which next step fits this situation?", "Post all the details in a public chat.",
           "Before sharing something from this situation, what can you check?",
           ("Whether everyone online already knows.", "Which details the intended recipient actually needs.", "Whether the whole file can be published immediately."),
           "Sharing only necessary details reduces avoidable exposure."),
    "si": ("මෙම අවස්ථාවට ගැළපෙන ඊළඟ පියවර කුමක්ද?", "සියලු තොරතුරු ප්‍රසිද්ධ සංවාදයක පළ කරන්න.",
           "මෙම අවස්ථාව ගැන යමක් බෙදාගැනීමට පෙර පරීක්ෂා කළ හැක්කේ කුමක්ද?",
           ("අන්තර්ජාලයේ සියලුදෙනා මෙය දන්නවාද.", "ලබන්නාට ඇත්තටම අවශ්‍ය තොරතුරු මොනවාද.", "මුළු ගොනුවම වහා පළ කළ හැකිද."),
           "අවශ්‍ය තොරතුරු පමණක් බෙදාගැනීම අනවශ්‍ය නිරාවරණය අඩු කරයි."),
    "ta": ("இந்தச் சூழலுக்கு ஏற்ற அடுத்த படி எது?", "எல்லா விவரங்களையும் பொது அரட்டையில் வெளியிடுங்கள்.",
           "இந்தச் சூழலிலிருந்து ஏதாவது பகிர்வதற்கு முன் எதைச் சரிபார்க்கலாம்?",
           ("இணையத்தில் அனைவரும் ஏற்கெனவே அறிவார்களா.", "பெறுநருக்கு உண்மையில் தேவையான விவரங்கள் எவை.", "முழுக் கோப்பையும் உடனே வெளியிடலாமா."),
           "தேவையான விவரங்களை மட்டும் பகிர்வது தேவையற்ற வெளிப்பாட்டைக் குறைக்கும்."),
}


def lesson(slug, language, *, reveal=False):
    title, objective, content, scenario, action, shortcut = LESSONS[slug][language]
    prompt, other, transfer, options, explanation = QUIZ[language]
    choices = [shortcut, other]
    position = tuple(LESSONS).index(slug) % 3
    choices.insert(position, action)
    questions = [
        {"prompt": prompt, "options": choices, "answer": position, "explanation": content},
        {"prompt": transfer, "options": options, "answer": 1, "explanation": explanation},
    ]
    if not reveal:
        questions = [{"prompt": row["prompt"], "options": row["options"]} for row in questions]
    return {"slug": slug, "title": title, "objective": objective, "content": content, "scenario": scenario,
            "translation_review_required": language != "en", "questions": questions}
