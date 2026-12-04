import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import aiDetectionArtwork from "../assets/medusa-ai-detection.webp";
import evidenceVaultArtwork from "../assets/medusa-evidence-vault.webp";
import heroGuardian from "../assets/medusa-hero-guardian.webp";
import recoverySupportArtwork from "../assets/medusa-recovery-support.webp";
import {
  createBrowserRouter,
  Link,
  NavLink,
  Outlet,
  useLocation,
  useParams,
} from "react-router";

type Language = "en" | "si" | "ta";

const translations: Record<string, [string, string]> = {
  "Home": ["මුල් පිටුව", "முகப்பு"],
  "Dashboard": ["උපකරණ පුවරුව", "கட்டுப்பாட்டுப் பலகை"],
  "Platform": ["වේදිකාව", "தளம்"],
  "Safety": ["ආරක්ෂාව", "பாதுகாப்பு"],
  "Our mission": ["අපේ මෙහෙවර", "எங்கள் நோக்கம்"],
  "Smart online safety for women": ["කාන්තාවන් සඳහා බුද්ධිමත් සබැඳි ආරක්ෂාව", "பெண்களுக்கான அறிவார்ந்த இணையப் பாதுகாப்பு"],
  "Your Identity.": ["ඔබේ අනන්‍යතාව.", "உங்கள் அடையாளம்."],
  "Your Safety.": ["ඔබේ ආරක්ෂාව.", "உங்கள் பாதுகாப்பு."],
  "Your Power.": ["ඔබේ ශක්තිය.", "உங்கள் சக்தி."],
  "Spot online abuse. Save proof. Get clear help. Your privacy comes first.": ["සබැඳි අපයෝජනය හඳුනාගන්න. සාක්ෂි සුරකින්න. පැහැදිලි උදව් ලබාගන්න. ඔබේ පෞද්ගලිකත්වය මුල් තැනයි.", "இணையத் துஷ்பிரயோகத்தைக் கண்டறியுங்கள். ஆதாரத்தைச் சேமியுங்கள். தெளிவான உதவியைப் பெறுங்கள். உங்கள் தனியுரிமை முதலில்."],
  "Get started": ["අරඹන්න", "தொடங்குங்கள்"],
  "See how it works": ["එය ක්‍රියා කරන ආකාරය බලන්න", "இது எவ்வாறு செயல்படுகிறது என்பதைப் பாருங்கள்"],
  "Designed for safer digital lives": ["වඩා ආරක්ෂිත ඩිජිටල් ජීවිත සඳහා", "பாதுகாப்பான டிஜிட்டல் வாழ்க்கைக்காக"],
  "Privacy-first product vision": ["පෞද්ගලිකත්වයට මුල් තැන", "தனியுரிமை முதன்மை"],
  "Spot": ["හඳුනාගන්න", "கண்டறியுங்கள்"],
  "Find signs of online harm": ["සබැඳි හානියේ සලකුණු සොයන්න", "இணையத் தீங்கின் அறிகுறிகளைக் கண்டறியுங்கள்"],
  "Understand": ["තේරුම් ගන්න", "புரிந்துகொள்ளுங்கள்"],
  "See how events may connect": ["සිදුවීම් සම්බන්ධ විය හැකි ආකාරය බලන්න", "நிகழ்வுகள் எவ்வாறு இணையலாம் என்பதைப் பாருங்கள்"],
  "Save": ["සුරකින්න", "சேமியுங்கள்"],
  "Keep your proof in one place": ["ඔබේ සාක්ෂි එකම තැනක තබන්න", "உங்கள் ஆதாரத்தை ஒரே இடத்தில் வைத்திருங்கள்"],
  "Recover": ["නැවත සවිමත් වන්න", "மீளுங்கள்"],
  "Find help and next steps": ["උදව් සහ ඊළඟ පියවර සොයන්න", "உதவியையும் அடுத்த படிகளையும் கண்டறியுங்கள்"],
  "One safe space": ["එක් ආරක්ෂිත අවකාශයක්", "ஒரே பாதுகாப்பான இடம்"],
  "See the": ["බලන්න", "பாருங்கள்"],
  "whole picture.": ["සම්පූර්ණ දසුන.", "முழுப் படத்தையும்."],
  "MEDUSA brings your safety tools together. Each step is clear and easy to follow.": ["MEDUSA ඔබේ ආරක්ෂණ මෙවලම් එකට ගෙන එයි. සෑම පියවරක්ම පැහැදිලි සහ පහසුයි.", "MEDUSA உங்கள் பாதுகாப்புக் கருவிகளை ஒன்றிணைக்கிறது. ஒவ்வொரு படியும் தெளிவாகவும் எளிதாகவும் இருக்கும்."],
  "Know what’s real.": ["සැබෑ දේ දැනගන්න.", "உண்மையானதை அறியுங்கள்."],
  "Know what to do.": ["කළ යුතු දේ දැනගන්න.", "என்ன செய்ய வேண்டும் என்பதை அறியுங்கள்."],
  "Analysis interface preview": ["විශ්ලේෂණ අතුරුමුහුණත් පෙරදසුන", "பகுப்பாய்வு இடைமுக முன்னோட்டம்"],
  "Attack-Chain Intelligence": ["ප්‍රහාර දාම බුද්ධිය", "தாக்குதல் தொடர் நுண்ணறிவு"],
  "See the pattern,": ["රටාව බලන්න,", "முறையைப் பாருங்கள்,"],
  "not just the incident.": ["සිදුවීම පමණක් නොවේ.", "சம்பவத்தை மட்டும் அல்ல."],
  "You don’t have to": ["ඔබට තනිවම", "நீங்கள் தனியாக"],
  "navigate it alone.": ["මෙය කරන්න අවශ්‍ය නැහැ.", "இதைச் சமாளிக்க வேண்டியதில்லை."],
  "Personal safety plan": ["පුද්ගලික ආරක්ෂිත සැලැස්ම", "தனிப்பட்ட பாதுகாப்புத் திட்டம்"],
  "Trauma-informed support": ["කම්පන සංවේදී සහාය", "மனஅதிர்வு உணர்வுள்ள ஆதரவு"],
  "Legal guidance": ["නීතිමය මගපෙන්වීම", "சட்ட வழிகாட்டுதல்"],
  "Safety is a right. Technology should protect it.": ["ආරක්ෂාව අයිතියකි. තාක්ෂණය එය රැකිය යුතුය.", "பாதுகாப்பு ஓர் உரிமை. தொழில்நுட்பம் அதைப் பாதுகாக்க வேண்டும்."],
  "Intelligent protection": ["බුද්ධිමත් ආරක්ෂාව", "நுண்ணறிவுப் பாதுகாப்பு"],
  "Protection suite": ["ආරක්ෂණ මෙවලම්", "பாதுகாப்புத் தொகுப்பு"],
  "Overview": ["දළ විශ්ලේෂණය", "மேலோட்டம்"],
  "AI Detection": ["AI හඳුනාගැනීම", "AI கண்டறிதல்"],
  "Attack Chain": ["ප්‍රහාර දාමය", "தாக்குதல் தொடர்"],
  "Evidence Vault": ["සාක්ෂි ගබඩාව", "ஆதாரப் பெட்டகம்"],
  "Recovery Centre": ["ප්‍රතිසාධන මධ්‍යස්ථානය", "மீட்பு மையம்"],
  "Identity Shield": ["අනන්‍යතා පලිහ", "அடையாளக் கவசம்"],
  "Harassment Radar": ["හිරිහැර රේඩාර්", "துன்புறுத்தல் ரேடார்"],
  "Deepfake Scan": ["ඩීප්ෆේක් පරීක්ෂාව", "டீப்ஃபேக் சோதனை"],
  "Impersonation Watch": ["ව්‍යාජ නිරූපණ නිරීක්ෂණය", "ஆள்மாறாட்டக் கண்காணிப்பு"],
  "Doxxing Defense": ["ඩොක්සිං ආරක්ෂාව", "தகவல் கசிவு பாதுகாப்பு"],
  "Account Monitor": ["ගිණුම් නිරීක්ෂණය", "கணக்கு கண்காணிப்பு"],
  "Threat Map": ["තර්ජන සිතියම", "அச்சுறுத்தல் வரைபடம்"],
  "Safety Plan": ["ආරක්ෂිත සැලැස්ම", "பாதுகாப்புத் திட்டம்"],
  "Trusted Circle": ["විශ්වාසනීය කවය", "நம்பக வட்டம்"],
  "Incident Log": ["සිදුවීම් සටහන", "சம்பவப் பதிவு"],
  "Legal Resources": ["නීතිමය සම්පත්", "சட்ட வளங்கள்"],
  "Learning Hub": ["ඉගෙනුම් මධ්‍යස්ථානය", "கற்றல் மையம்"],
  "Integrations": ["ඒකාබද්ධ කිරීම්", "ஒருங்கிணைப்புகள்"],
  "Settings": ["සැකසුම්", "அமைப்புகள்"],
  "Privacy controls": ["පෞද්ගලිකත්ව පාලන", "தனியுரிமைக் கட்டுப்பாடுகள்"],
  "Designed for private use": ["පුද්ගලික භාවිතය සඳහා නිර්මාණය කර ඇත", "தனிப்பட்ட பயன்பாட்டிற்காக வடிவமைக்கப்பட்டது"],
  "Good morning, Amara": ["සුබ උදෑසනක්, අමරා", "காலை வணக்கம், அமரா"],
  "Your online safety. All in one place.": ["ඔබේ සබැඳි ආරක්ෂාව. සියල්ල එකම තැනක.", "உங்கள் இணையப் பாதுகாப்பு. அனைத்தும் ஒரே இடத்தில்."],
  "Protect your identity. Save proof. Find support.": ["ඔබේ අනන්‍යතාව ආරක්ෂා කරන්න. සාක්ෂි සුරකින්න. සහාය සොයන්න.", "உங்கள் அடையாளத்தைப் பாதுகாக்கவும். ஆதாரத்தைச் சேமிக்கவும். உதவி பெறவும்."],
  "Safety plan": ["ආරක්ෂිත සැලැස්ම", "பாதுகாப்புத் திட்டம்"],
  "Open scan demo": ["පරීක්ෂණ ආදර්ශය විවෘත කරන්න", "சோதனை மாதிரியைத் திற"],
  "Product overview": ["නිෂ්පාදන දළ විශ්ලේෂණය", "தயாரிப்பு மேலோட்டம்"],
  "Your safety tools are ready": ["ඔබේ ආරක්ෂණ මෙවලම් සූදානම්", "உங்கள் பாதுகாப்புக் கருவிகள் தயார்"],
  "Choose a tool below. Start when you are ready.": ["පහත මෙවලමක් තෝරන්න. ඔබ සූදානම් වූ විට අරඹන්න.", "கீழே ஒரு கருவியைத் தேர்வு செய்யுங்கள். தயாரானதும் தொடங்குங்கள்."],
  "Experience": ["අත්දැකීම", "அனுபவம்"],
  "19 connected modules": ["සම්බන්ධිත මොඩියුල 19", "19 இணைந்த தொகுதிகள்"],
  "Incident reports": ["සිදුවීම් වාර්තා", "சம்பவ அறிக்கைகள்"],
  "Evidence items": ["සාක්ෂි අයිතම", "ஆதார உருப்படிகள்"],
  "Pending review": ["සමාලෝචනයට නියමිත", "மதிப்பாய்வு நிலுவையில்"],
  "Trusted contacts": ["විශ්වාසනීය සම්බන්ධතා", "நம்பகத் தொடர்புகள்"],
  "Sample records": ["නියැදි වාර්තා", "மாதிரிப் பதிவுகள்"],
  "Needs attention": ["අවධානය අවශ්‍යයි", "கவனம் தேவை"],
  "Example circle": ["උදාහරණ කවය", "மாதிரி வட்டம்"],
  "Example intelligence": ["උදාහරණ බුද්ධිය", "மாதிரி நுண்ணறிவு"],
  "Protection activity": ["ආරක්ෂණ ක්‍රියාකාරකම්", "பாதுகாப்புச் செயல்பாடு"],
  "Last 7 days": ["පසුගිය දින 7", "கடந்த 7 நாட்கள்"],
  "Last 30 days": ["පසුගිය දින 30", "கடந்த 30 நாட்கள்"],
  "Timeline": ["කාලරේඛාව", "காலவரிசை"],
  "Recent activity": ["මෑත ක්‍රියාකාරකම්", "சமீபத்திய செயல்பாடு"],
  "View all": ["සියල්ල බලන්න", "அனைத்தையும் காண்க"],
  "Full identity scan complete": ["සම්පූර්ණ අනන්‍යතා පරීක්ෂාව අවසන්", "முழு அடையாளச் சோதனை முடிந்தது"],
  "Impersonation reviewed": ["ව්‍යාජ නිරූපණය සමාලෝචනය කළා", "ஆள்மாறாட்டம் மதிப்பாய்வு செய்யப்பட்டது"],
  "Evidence encrypted": ["සාක්ෂි සංකේතනය කර ඇත", "ஆதாரம் குறியாக்கப்பட்டது"],
  "Trusted contact updated": ["විශ්වාසනීය සම්බන්ධතාව යාවත්කාලීන කළා", "நம்பகத் தொடர்பு புதுப்பிக்கப்பட்டது"],
  "Recommended for you": ["ඔබ සඳහා නිර්දේශිතයි", "உங்களுக்கான பரிந்துரைகள்"],
  "Simple steps to stay safer": ["වඩා ආරක්ෂිත වීමට සරල පියවර", "பாதுகாப்பாக இருக்க எளிய படிகள்"],
  "View all recommendations": ["සියලු නිර්දේශ බලන්න", "அனைத்து பரிந்துரைகளையும் காண்க"],
  "Check your public profiles": ["ඔබේ පොදු පැතිකඩ පරීක්ෂා කරන්න", "உங்கள் பொது சுயவிவரங்களைச் சரிபார்க்கவும்"],
  "Add people you trust": ["ඔබ විශ්වාස කරන අය එක් කරන්න", "நீங்கள் நம்பும் நபர்களைச் சேர்க்கவும்"],
  "Learn to spot fake content": ["ව්‍යාජ අන්තර්ගතය හඳුනාගන්න ඉගෙන ගන්න", "போலி உள்ளடக்கத்தைக் கண்டறிய கற்றுக்கொள்ளுங்கள்"],
  "Start check": ["පරීක්ෂාව අරඹන්න", "சோதனையைத் தொடங்கு"],
  "Add contacts": ["සම්බන්ධතා එක් කරන්න", "தொடர்புகளைச் சேர்"],
  "Learn more": ["තව දැනගන්න", "மேலும் அறிக"],
  "MEDUSA Intelligence Demo": ["MEDUSA බුද්ධි ආදර්ශය", "MEDUSA நுண்ணறிவு மாதிரி"],
  "AI Detection Centre": ["AI හඳුනාගැනීමේ මධ්‍යස්ථානය", "AI கண்டறிதல் மையம்"],
  "Try a sample content check. This is only a demo.": ["නියැදි අන්තර්ගත පරීක්ෂාවක් කරන්න. මෙය ආදර්ශයක් පමණි.", "மாதிரி உள்ளடக்கச் சோதனையை முயற்சிக்கவும். இது ஒரு விளக்க மாதிரி மட்டுமே."],
  "Interface preview": ["අතුරුමුහුණත් පෙරදසුන", "இடைமுக முன்னோட்டம்"],
  "New analysis": ["නව විශ්ලේෂණය", "புதிய பகுப்பாய்வு"],
  "What do you want to check?": ["ඔබට පරීක්ෂා කිරීමට අවශ්‍ය කුමක්ද?", "நீங்கள் எதைச் சோதிக்க விரும்புகிறீர்கள்?"],
  "Image": ["රූපය", "படம்"],
  "Video": ["වීඩියෝ", "காணொளி"],
  "Audio": ["ශ්‍රව්‍ය", "ஒலி"],
  "Message": ["පණිවිඩය", "செய்தி"],
  "Drop a file here": ["ගොනුවක් මෙහි දමන්න", "கோப்பை இங்கே இடுங்கள்"],
  "Ready for private analysis": ["පුද්ගලික විශ්ලේෂණයට සූදානම්", "தனிப்பட்ட பகுப்பாய்வுக்குத் தயார்"],
  "Demonstration only.": ["නිරූපණයක් පමණි.", "விளக்க மாதிரி மட்டுமே."],
  "Your file is not uploaded or checked.": ["ඔබේ ගොනුව උඩුගත හෝ පරීක්ෂා නොකෙරේ.", "உங்கள் கோப்பு பதிவேற்றப்படவோ சோதிக்கப்படவோ இல்லை."],
  "Preview analysis flow": ["විශ්ලේෂණ ක්‍රියාවලිය පෙරදසුන් කරන්න", "பகுப்பாய்வு ஓட்டத்தை முன்னோட்டமிடு"],
  "Running demonstration…": ["නිරූපණය ක්‍රියාත්මකයි…", "விளக்க மாதிரி இயங்குகிறது…"],
  "Example result": ["උදාහරණ ප්‍රතිඵලය", "மாதிரி முடிவு"],
  "Sample result": ["නියැදි ප්‍රතිඵලය", "மாதிரி முடிவு"],
  "These sample scores show how a result may look.": ["මෙම නියැදි ලකුණු ප්‍රතිඵලයක් පෙනෙන ආකාරය පෙන්වයි.", "இந்த மாதிரி மதிப்பெண்கள் ஒரு முடிவு எப்படி இருக்கும் என்பதைக் காட்டுகின்றன."],
  "Visual integrity": ["දෘශ්‍ය අඛණ්ඩතාව", "காட்சி ஒருமைப்பாடு"],
  "Metadata consistency": ["පාරදත්ත අනුකූලතාව", "மெட்டாடேட்டா ஒத்திசைவு"],
  "AI generation likelihood": ["AI ජනන සම්භාවිතාව", "AI உருவாக்க வாய்ப்பு"],
  "Explore result layout": ["ප්‍රතිඵල සැලැස්ම ගවේෂණය කරන්න", "முடிவு அமைப்பை ஆராயுங்கள்"],
  "Analysis history": ["විශ්ලේෂණ ඉතිහාසය", "பகுப்பாய்வு வரலாறு"],
  "Your recent checks": ["ඔබේ මෑත පරීක්ෂණ", "உங்கள் சமீபத்திய சோதனைகள்"],
  "Flagship intelligence workspace": ["ප්‍රමුඛ බුද්ධි වැඩබිම", "முதன்மை நுண்ணறிவுப் பணியிடம்"],
  "Digital Abuse": ["ඩිජිටල් අපයෝජනය", "டிஜிட்டல் துஷ்பிரயோகம்"],
  "See how separate events may be linked.": ["වෙන වෙන සිදුවීම් සම්බන්ධ විය හැකි ආකාරය බලන්න.", "தனித்தனி நிகழ்வுகள் எவ்வாறு இணைக்கப்படலாம் என்பதைப் பாருங்கள்."],
  "Scenario demonstration": ["සිද්ධි නිරූපණය", "சூழல் விளக்க மாதிரி"],
  "Export intelligence": ["බුද්ධි තොරතුරු අපනයනය", "நுண்ணறிவை ஏற்றுமதி செய்"],
  "Active chain": ["සක්‍රිය දාමය", "செயலில் உள்ள தொடர்"],
  "Risk trajectory": ["අවදානම් ගමන්මග", "ஆபத்துப் போக்கு"],
  "Platforms observed": ["නිරීක්ෂිත වේදිකා", "கண்காணிக்கப்பட்ட தளங்கள்"],
  "First detected": ["මුලින් හඳුනාගත්තේ", "முதலில் கண்டறியப்பட்டது"],
  "Initial contact": ["මුල් සම්බන්ධතාව", "ஆரம்பத் தொடர்பு"],
  "Social engineering": ["සමාජ ඉංජිනේරුකරණය", "சமூகப் பொறியியல்"],
  "Identity exposure": ["අනන්‍යතා නිරාවරණය", "அடையாள வெளிப்பாடு"],
  "Impersonation": ["ව්‍යාජ නිරූපණය", "ஆள்மாறாட்டம்"],
  "Harassment": ["හිරිහැර", "துன்புறுத்தல்"],
  "Sample AI insight": ["නියැදි AI අවබෝධය", "மாதிரி AI நுண்ணறிவு"],
  "These events may be part of the same pattern.": ["මෙම සිදුවීම් එකම රටාවේ කොටස් විය හැක.", "இந்த நிகழ்வுகள் ஒரே முறையின் பகுதிகளாக இருக்கலாம்."],
  "This is sample data.": ["මෙය නියැදි දත්තයි.", "இது மாதிரித் தரவு."],
  "High relevance": ["ඉහළ අදාළත්වය", "அதிக தொடர்பு"],
  "This event may be linked to the same pattern.": ["මෙම සිදුවීම එම රටාවට සම්බන්ධ විය හැක.", "இந்த நிகழ்வு அதே முறையுடன் இணைக்கப்பட்டிருக்கலாம்."],
  "Correlated evidence": ["සම්බන්ධිත සාක්ෂි", "தொடர்புடைய ஆதாரம்"],
  "Open full evidence": ["සම්පූර්ණ සාක්ෂි විවෘත කරන්න", "முழு ஆதாரத்தைத் திற"],
  "Evidence management concept": ["සාක්ෂි කළමනාකරණ සංකල්පය", "ஆதார மேலாண்மைக் கருத்து"],
  "Sort, review, and export your online evidence.": ["ඔබේ සබැඳි සාක්ෂි වර්ග කර, සමාලෝචනය කර, අපනයනය කරන්න.", "உங்கள் இணைய ஆதாரத்தை வரிசைப்படுத்தி, மதிப்பாய்வு செய்து, ஏற்றுமதி செய்யுங்கள்."],
  "Unlock preview": ["පෙරදසුන අගුළු හරින්න", "முன்னோட்டத்தைத் திற"],
  "Lock preview": ["පෙරදසුන අගුළු දමන්න", "முன்னோட்டத்தைப் பூட்டு"],
  "Add sample": ["නියැදියක් එක් කරන්න", "மாதிரியைச் சேர்"],
  "Preview locked": ["පෙරදසුන අගුළු දමා ඇත", "முன்னோட்டம் பூட்டப்பட்டது"],
  "Interface demonstration": ["අතුරුමුහුණත් නිරූපණය", "இடைமுக விளக்க மாதிரி"],
  "Your evidence, kept in one place": ["ඔබේ සාක්ෂි එකම තැනක", "உங்கள் ஆதாரம் ஒரே இடத்தில்"],
  "Demo only. No files are uploaded or saved.": ["ආදර්ශයක් පමණි. කිසිදු ගොනුවක් උඩුගත හෝ සුරකින්නේ නැත.", "விளக்க மாதிரி மட்டுமே. கோப்புகள் பதிவேற்றப்படவோ சேமிக்கப்படவோ இல்லை."],
  "sample items": ["නියැදි අයිතම", "மாதிரி உருப்படிகள்"],
  "All items": ["සියලු අයිතම", "அனைத்து உருப்படிகள்"],
  "Images": ["රූප", "படங்கள்"],
  "Messages": ["පණිවිඩ", "செய்திகள்"],
  "Sample evidence card": ["නියැදි සාක්ෂි කාඩ්පත", "மாதிரி ஆதார அட்டை"],
  "Your pace. Your choices.": ["ඔබේ වේගය. ඔබේ තේරීම්.", "உங்கள் வேகம். உங்கள் தேர்வுகள்."],
  "Find clear next steps and people who can help.": ["පැහැදිලි ඊළඟ පියවර සහ උදව් කළ හැකි අය සොයන්න.", "தெளிவான அடுத்த படிகளையும் உதவக்கூடிய நபர்களையும் கண்டறியுங்கள்."],
  "Trauma-informed": ["කම්පන සංවේදී", "மனஅதிர்வு உணர்வுடன்"],
  "A quick check-in": ["කෙටි විමසුමක්", "ஒரு சிறிய நல விசாரிப்பு"],
  "How are you feeling today?": ["අද ඔබට හැඟෙන්නේ කොහොමද?", "இன்று நீங்கள் எப்படி உணர்கிறீர்கள்?"],
  "Only you can see this choice.": ["මෙම තේරීම දැකිය හැක්කේ ඔබට පමණි.", "இந்தத் தேர்வை நீங்கள் மட்டுமே பார்க்க முடியும்."],
  "Overwhelmed": ["අතිශයින් පීඩිතයි", "மிகுந்த அழுத்தம்"],
  "Uncertain": ["අවිනිශ්චිතයි", "நிச்சயமில்லை"],
  "Steady": ["ස්ථාවරයි", "நிலையாக"],
  "Stronger": ["වඩා ශක්තිමත්", "மேலும் வலிமையாக"],
  "Take a moment": ["මොහොතක් ගන්න", "சிறிது நேரம் எடுத்துக்கொள்ளுங்கள்"],
  "Your next step": ["ඔබේ ඊළඟ පියවර", "உங்கள் அடுத்த படி"],
  "Continue your safety plan": ["ඔබේ ආරක්ෂිත සැලැස්ම දිගටම කරගෙන යන්න", "உங்கள் பாதுகாப்புத் திட்டத்தைத் தொடருங்கள்"],
  "You have finished three of five sample steps.": ["ඔබ නියැදි පියවර පහෙන් තුනක් අවසන් කර ඇත.", "ஐந்து மாதிரிப் படிகளில் மூன்றை முடித்துள்ளீர்கள்."],
  "Continue plan": ["සැලැස්ම දිගටම කරගෙන යන්න", "திட்டத்தைத் தொடருங்கள்"],
  "People you trust": ["ඔබ විශ්වාස කරන අය", "நீங்கள் நம்பும் நபர்கள்"],
  "Your support circle": ["ඔබේ සහාය කවය", "உங்கள் ஆதரவு வட்டம்"],
  "Keep your trusted contacts in one place.": ["ඔබේ විශ්වාසනීය සම්බන්ධතා එකම තැනක තබා ගන්න.", "உங்கள் நம்பகத் தொடர்புகளை ஒரே இடத்தில் வைத்திருங்கள்."],
  "Manage sample contacts": ["නියැදි සම්බන්ධතා කළමනාකරණය", "மாதிரித் தொடர்புகளை நிர்வகி"],
  "Know your options": ["ඔබේ විකල්ප දැනගන්න", "உங்கள் விருப்பங்களை அறியுங்கள்"],
  "Practical & legal guidance": ["ප්‍රායෝගික සහ නීතිමය මගපෙන්වීම", "நடைமுறை மற்றும் சட்ட வழிகாட்டுதல்"],
  "Find useful information for your location.": ["ඔබේ ස්ථානයට ප්‍රයෝජනවත් තොරතුරු සොයන්න.", "உங்கள் இடத்திற்கான பயனுள்ள தகவலைக் கண்டறியுங்கள்."],
  "Documenting incidents": ["සිදුවීම් ලේඛනගත කිරීම", "சம்பவங்களை ஆவணப்படுத்துதல்"],
  "Reporting platform abuse": ["වේදිකා අපයෝජනය වාර්තා කිරීම", "தளத் துஷ்பிரயோகத்தைப் புகாரளித்தல்"],
  "Finding local support": ["දේශීය සහාය සොයාගැනීම", "உள்ளூர் ஆதரவைக் கண்டறிதல்"],
  "Explore resources": ["සම්පත් ගවේෂණය කරන්න", "வளங்களை ஆராயுங்கள்"],
  "Need immediate support?": ["වහාම සහාය අවශ්‍යද?", "உடனடி ஆதரவு தேவையா?"],
  "Find support now": ["දැන් සහාය සොයන්න", "இப்போது ஆதரவைப் பெறுங்கள்"],
  "MEDUSA Protection Suite": ["MEDUSA ආරක්ෂණ මෙවලම්", "MEDUSA பாதுகாப்புத் தொகுப்பு"],
  "Preview check": ["පරීක්ෂාව පෙරදසුන් කරන්න", "சோதனையை முன்னோட்டமிடு"],
  "Feature demonstration": ["විශේෂාංග නිරූපණය", "அம்ச விளக்க மாதிரி"],
  "See your signals. Understand the risk. Choose a clear next step.": ["ඔබේ සංඥා බලන්න. අවදානම තේරුම් ගන්න. පැහැදිලි ඊළඟ පියවරක් තෝරන්න.", "உங்கள் சமிக்ஞைகளைப் பாருங்கள். ஆபத்தைப் புரிந்துகொள்ளுங்கள். தெளிவான அடுத்த படியைத் தேர்வு செய்யுங்கள்."],
  "View feature details": ["විශේෂාංග විස්තර බලන්න", "அம்ச விவரங்களைக் காண்க"],
  "Feature status": ["විශේෂාංග තත්ත්වය", "அம்ச நிலை"],
  "Preview": ["පෙරදසුන", "முன்னோட்டம்"],
  "Concept interface": ["සංකල්ප අතුරුමුහුණත", "கருத்து இடைமுகம்"],
  "Sample signals": ["නියැදි සංඥා", "மாதிரி சமிக்ஞைகள்"],
  "Illustrative data": ["නිදර්ශන දත්ත", "விளக்கத் தரவு"],
  "Example actions": ["උදාහරණ ක්‍රියා", "மாதிரி செயல்கள்"],
  "Demonstration": ["නිරූපණය", "விளக்க மாதிரி"],
  "MEDUSA AI insight": ["MEDUSA AI අවබෝධය", "MEDUSA AI நுண்ணறிவு"],
  "Clear steps. No confusion.": ["පැහැදිලි පියවර. ව්‍යාකූලතාවක් නැහැ.", "தெளிவான படிகள். குழப்பம் இல்லை."],
  "MEDUSA turns complex signals into short, useful guidance.": ["MEDUSA සංකීර්ණ සංඥා කෙටි, ප්‍රයෝජනවත් මගපෙන්වීමක් බවට පත් කරයි.", "MEDUSA சிக்கலான சமிக்ஞைகளைச் சுருக்கமான, பயனுள்ள வழிகாட்டுதலாக மாற்றுகிறது."],
  "Return to dashboard": ["දළ විශ්ලේෂණයට ආපසු යන්න", "முகப்பிற்குத் திரும்பு"],
  "Identity protection": ["අනන්‍යතා ආරක්ෂාව", "அடையாளப் பாதுகாப்பு"],
  "Feature preview": ["විශේෂාංග පෙරදසුන", "அம்ச முன்னோட்டம்"],
  "Explore": ["ගවේෂණය", "ஆராயுங்கள்"],
  "AI analysis": ["AI විශ්ලේෂණය", "AI பகுப்பாய்வு"],
  "Demo interface": ["ආදර්ශ අතුරුමුහුණත", "மாதிரி இடைமுகம்"],
  "Demo": ["ආදර්ශය", "மாதிரி"],
  "Attack-Chain": ["ප්‍රහාර දාමය", "தாக்குதல் தொடர்"],
  "Elevated ↑": ["ඉහළ ගිය ↑", "உயர்ந்துள்ளது ↑"],
  "05 stages": ["අදියර 05", "05 நிலைகள்"],
  "12 days ago": ["දින 12 කට පෙර", "12 நாட்களுக்கு முன்பு"],
  "Unknown account": ["නාඳුනන ගිණුම", "அறியப்படாத கணக்கு"],
  "Trust manipulation": ["විශ්වාසය අවභාවිතය", "நம்பிக்கை மோசடி"],
  "Personal data found": ["පුද්ගලික දත්ත හමුවිය", "தனிப்பட்ட தரவு கண்டறியப்பட்டது"],
  "Fake profile created": ["ව්‍යාජ පැතිකඩක් සාදන ලදී", "போலி சுயவிவரம் உருவாக்கப்பட்டது"],
  "Cross-platform": ["වේදිකා හරහා", "பல தளங்களில்"],
  "Sample case #MD-2026-0419": ["නියැදි සිද්ධිය #MD-2026-0419", "மாதிரி வழக்கு #MD-2026-0419"],
  "Account screenshot": ["ගිණුම් තිර රුව", "கணக்கு திரைப்பிடிப்பு"],
  "Message pattern": ["පණිවිඩ රටාව", "செய்தி முறை"],
  "Cross-platform · 14:41": ["වේදිකා හරහා · 14:41", "பல தளங்களில் · 14:41"],
  "Network signal": ["ජාල සංඥාව", "பிணைய சமிக்ஞை"],
  "Matched identifier": ["ගැලපෙන හඳුනාගැනීම", "பொருந்திய அடையாளங்காட்டி"],
  "or choose a file · up to 100MB": ["හෝ ගොනුවක් තෝරන්න · 100MB දක්වා", "அல்லது கோப்பைத் தேர்ந்தெடுக்கவும் · 100MB வரை"],
  "Sample result · Image": ["නියැදි ප්‍රතිඵලය · රූපය", "மாதிரி முடிவு · படம்"],
  "Sample result · Audio": ["නියැදි ප්‍රතිඵලය · ශ්‍රව්‍ය", "மாதிரி முடிவு · ஒலி"],
  "Sample result · Message": ["නියැදි ප්‍රතිඵලය · පණිවිඩය", "மாதிரி முடிவு · செய்தி"],
  "Search your evidence…": ["ඔබේ සාක්ෂි සොයන්න…", "உங்கள் ஆதாரத்தைத் தேடுங்கள்…"],
  "Screenshot": ["තිර රුව", "திரைப்பிடிப்பு"],
  "Instagram profile": ["Instagram පැතිකඩ", "Instagram சுயவிவரம்"],
  "Today · 14:32": ["අද · 14:32", "இன்று · 14:32"],
  "Message export": ["පණිවිඩ අපනයනය", "செய்தி ஏற்றுமதி"],
  "Conversation thread": ["සංවාද පෙළ", "உரையாடல் தொடர்"],
  "Yesterday · 21:08": ["ඊයේ · 21:08", "நேற்று · 21:08"],
  "Audio recording": ["ශ්‍රව්‍ය පටිගත කිරීම", "ஒலிப் பதிவு"],
  "Voice message": ["හඬ පණිවිඩය", "குரல் செய்தி"],
  "Web capture": ["වෙබ් ග්‍රහණය", "வலைப் பதிவு"],
  "Impersonation page": ["ව්‍යාජ නිරූපණ පිටුව", "ஆள்மாறாட்டப் பக்கம்"],
  "Breathe in · 4 seconds": ["හුස්ම ගන්න · තත්පර 4", "மூச்சை உள்ளிழுக்கவும் · 4 விநாடிகள்"],
  "8 connected accounts · 08:42": ["සම්බන්ධිත ගිණුම් 8 · 08:42", "8 இணைந்த கணக்குகள் · 08:42"],
  "Instagram · Yesterday": ["Instagram · ඊයේ", "Instagram · நேற்று"],
  "4 new items · Mon": ["නව අයිතම 4 · සඳුදා", "4 புதிய உருப்படிகள் · திங்கள்"],
  "Safety circle · Sun": ["ආරක්ෂක කවය · ඉරිදා", "பாதுகாப்பு வட்டம் · ஞாயிறு"],
  "2 min setup": ["මිනිත්තු 2 සැකසුම", "2 நிமிட அமைப்பு"],
  "Safety essential": ["ආරක්ෂක අත්‍යවශ්‍යතාව", "பாதுகாப்பு அத்தியாவசியம்"],
  "5 min guide": ["මිනිත්තු 5 මගපෙන්වීම", "5 நிமிட வழிகாட்டி"],
  "Mon": ["සඳු", "திங்"],
  "Tue": ["අඟ", "செவ்"],
  "Wed": ["බදා", "புத"],
  "Thu": ["බ්‍රහ", "வியா"],
  "Fri": ["සිකු", "வெள்"],
  "Sat": ["සෙන", "சனி"],
  "Sun": ["ඉරි", "ஞாயி"],
};

const originalText = new WeakMap<Text, string>();
const lastWrittenText = new WeakMap<Text, string>();
const originalPlaceholder = new WeakMap<Element, string>();
const lastWrittenPlaceholder = new WeakMap<Element, string>();

const lowercaseTranslations = new Map<string, [string, string]>(
  Object.entries(translations).map(([key, value]) => [key.toLowerCase(), value])
);

function translateText(value: string, language: Language) {
  if (language === "en") return value;
  const match = value.match(/^(\s*)(.*?)(\s*)$/s);
  if (!match || !match[2]) return value;
  const trimmed = match[2];
  const langIdx = language === "si" ? 0 : 1;

  const exact = translations[trimmed]?.[langIdx];
  if (exact) return `${match[1]}${exact}${match[3]}`;

  const stageMatch = trimmed.match(/^Stage (\d+) intelligence$/);
  if (stageMatch) {
    const stageNum = stageMatch[1];
    const text = language === "si" ? `අදියර ${stageNum} බුද්ධි තොරතුරු` : `நிலை ${stageNum} நுண்ணறிவு`;
    return `${match[1]}${text}${match[3]}`;
  }

  const helpMatch = trimmed.match(/^See how (.+) can help you\.$/);
  if (helpMatch) {
    const label = lowercaseTranslations.get(helpMatch[1].toLowerCase())?.[langIdx] ?? helpMatch[1];
    const text = language === "si" ? `${label} ඔබට උදව් කරන ආකාරය බලන්න.` : `${label} உங்களுக்கு எவ்வாறு உதவும் என்பதைப் பாருங்கள்.`;
    return `${match[1]}${text}${match[3]}`;
  }

  const exploreMatch = trimmed.match(/^Explore (.+)\.$/);
  if (exploreMatch) {
    const label = lowercaseTranslations.get(exploreMatch[1].toLowerCase())?.[langIdx] ?? exploreMatch[1];
    const text = language === "si" ? `${label} ගවේෂණය කරන්න.` : `${label} ஆராயுங்கள்.`;
    return `${match[1]}${text}${match[3]}`;
  }

  return value;
}

function useLocalizedDocument(language: Language, rootRef: RefObject<HTMLElement | null>, routeKey: string) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const localizeTextNode = (node: Text) => {
      const current = node.nodeValue ?? "";
      if (!originalText.has(node) || (lastWrittenText.has(node) && current !== lastWrittenText.get(node))) {
        originalText.set(node, current);
      }
      const source = originalText.get(node) ?? current;
      const next = translateText(source, language);
      lastWrittenText.set(node, next);
      if (current !== next) node.nodeValue = next;
    };

    const localizeElementAttributes = (el: Element) => {
      if (el.hasAttribute("placeholder")) {
        const current = el.getAttribute("placeholder") ?? "";
        if (!originalPlaceholder.has(el) || (lastWrittenPlaceholder.has(el) && current !== lastWrittenPlaceholder.get(el))) {
          originalPlaceholder.set(el, current);
        }
        const source = originalPlaceholder.get(el) ?? current;
        const next = translateText(source, language);
        lastWrittenPlaceholder.set(el, next);
        if (current !== next) el.setAttribute("placeholder", next);
      }
    };

    const localize = (target: Node) => {
      if (target.nodeType === Node.TEXT_NODE) {
        localizeTextNode(target as Text);
        return;
      }
      if (target instanceof Element) {
        localizeElementAttributes(target);
        target.querySelectorAll("[placeholder]").forEach(localizeElementAttributes);
      }
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode() as Text | null;
      while (node) {
        localizeTextNode(node);
        node = walker.nextNode() as Text | null;
      }
    };

    localize(root);
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(localize);
        if (mutation.type === "characterData") localize(mutation.target);
        if (mutation.type === "attributes" && mutation.target instanceof Element) {
          localizeElementAttributes(mutation.target);
        }
      });
    });
    observer.observe(root, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["placeholder"],
    });
    return () => observer.disconnect();
  }, [language, rootRef, routeKey]);
}

type Theme = "light" | "dark";

interface PreferencesContextValue {
  theme: Theme;
  setTheme: (next: Theme) => void;
  language: Language;
  setLanguage: (next: Language) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

function readStoredTheme(): Theme {
  return localStorage.getItem("medusa-theme") === "dark" ? "dark" : "light";
}

function readStoredLanguage(): Language {
  const saved = localStorage.getItem("medusa-language");
  return saved === "si" || saved === "ta" ? saved : "en";
}

function usePreferences() {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used within RootLayout");
  return ctx;
}

function RootLayout() {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const [language, setLanguage] = useState<Language>(readStoredLanguage);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("medusa-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem("medusa-language", language);
  }, [language]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "medusa-theme") setTheme(readStoredTheme());
      if (event.key === "medusa-language") setLanguage(readStoredLanguage());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useLocalizedDocument(language, rootRef, location.pathname);

  const value = useMemo(() => ({ theme, setTheme, language, setLanguage }), [theme, language]);

  return (
    <PreferencesContext.Provider value={value}>
      <div ref={rootRef}>
        <Outlet />
      </div>
    </PreferencesContext.Provider>
  );
}

type IconName =
  | "grid" | "scan" | "network" | "vault" | "heart" | "shield" | "eye"
  | "spark" | "user" | "pin" | "activity" | "map" | "plan" | "users"
  | "file" | "scale" | "learn" | "link" | "settings" | "moon" | "sun"
  | "bell" | "lock" | "arrow" | "check" | "upload" | "menu" | "close" | "home";

const paths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  scan: <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="12" r="3"/></>,
  network: <><circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="m10.7 7.2-4.3 8.6M13.3 7.2l4.3 8.6M7.5 18h9"/></>,
  vault: <><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M12 9v3l2 1M7 4v16"/></>,
  heart: <path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0L12 5.8l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.4 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z"/>,
  shield: <path d="M12 22s8-3.8 8-10V5l-8-3-8 3v7c0 6.2 8 10 8 10Z"/>,
  eye: <><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
  spark: <path d="m12 2 1.4 5.1L18 9l-4.6 1.9L12 16l-1.4-5.1L6 9l4.6-1.9L12 2ZM5 16l.8 2.2L8 19l-2.2.8L5 22l-.8-2.2L2 19l2.2-.8L5 16Z"/>,
  user: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></>,
  activity: <path d="M3 12h4l2-6 4 12 2-6h6"/>,
  map: <><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/></>,
  plan: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5"/></>,
  file: <><path d="M6 2h8l4 4v16H6V2Z"/><path d="M14 2v5h5M9 13h6M9 17h4"/></>,
  scale: <><path d="M12 3v18M5 6h14M5 6l-3 6h6L5 6ZM19 6l-3 6h6l-3-6ZM8 21h8"/></>,
  learn: <><path d="m2 7 10-4 10 4-10 4L2 7Z"/><path d="M6 9v6c3 3 9 3 12 0V9"/></>,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.2 1.2"/><path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.2-1.2"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/></>,
  moon: <path d="M20 15.5A9 9 0 0 1 8.5 4 8 8 0 1 0 20 15.5Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/></>,
  lock: <><rect x="4" y="10" width="16" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  upload: <><path d="M12 16V3M7 8l5-5 5 5"/><path d="M4 15v5h16v-5"/></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v11h14V10M9 21v-7h6v7"/></>,
};

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Logo({ compact = false }: { compact?: boolean }) {
  return <Link to="/" className="logo" aria-label="MEDUSA home">
    <svg className="logo-mark" viewBox="0 0 48 48" aria-hidden="true">
      <defs>
        <linearGradient id="medusa-g" x1="5" y1="42" x2="42" y2="4"><stop stopColor="#86133F"/><stop offset=".42" stopColor="#C2185B"/><stop offset=".78" stopColor="#D65387"/><stop offset="1" stopColor="#E9B8C8"/></linearGradient>
        <filter id="logo-glow"><feDropShadow dx="0" dy="3" stdDeviation="2.5" floodColor="#C2185B" floodOpacity=".35"/></filter>
      </defs>
      <path filter="url(#logo-glow)" fill="url(#medusa-g)" stroke="#86133F" strokeWidth="1.2" d="M24 2.5 42 9v13.4C42 34.8 31.8 42.2 24 46 16.2 42.2 6 34.8 6 22.4V9l18-6.5Z"/>
      <path fill="#FFFFFF" d="M16.2 14.2c3-3.1 6.3-2.2 7.8.3 1.5-2.5 4.8-3.4 7.8-.3-1.8.2-3.4 1.5-3.7 3.5-.5 3.1 2.1 4.4 3.7 6.7-1.9-1-3.8-1.2-5.5-.2 3 2.2 4.1 5.8 2.7 9.1-.7-2.2-2.5-3.7-5-4.2-2.5.5-4.3 2-5 4.2-1.4-3.3-.3-6.9 2.7-9.1-1.7-1-3.6-.8-5.5.2 1.6-2.3 4.2-3.6 3.7-6.7-.3-2-1.9-3.3-3.7-3.5Z"/>
      <path fill="none" stroke="#D4AF68" strokeWidth="1.7" strokeLinecap="round" d="M13 28c-3 2.5-2.7 5.7.5 7.6M35 28c3 2.5 2.7 5.7-.5 7.6"/>
    </svg>
    {!compact && <span>MEDUSA<small>Intelligent protection</small></span>}
  </Link>;
}

const modules: { label: string; path: string; icon: IconName }[] = [
  { label: "Overview", path: "/app", icon: "grid" },
  { label: "AI Detection", path: "/app/detection", icon: "scan" },
  { label: "Attack Chain", path: "/app/attack-chain", icon: "network" },
  { label: "Evidence Vault", path: "/app/vault", icon: "vault" },
  { label: "Recovery Centre", path: "/app/recovery", icon: "heart" },
  { label: "Identity Shield", path: "/app/module/identity-shield", icon: "shield" },
  { label: "Harassment Radar", path: "/app/module/harassment-radar", icon: "activity" },
  { label: "Deepfake Scan", path: "/app/module/deepfake-scan", icon: "eye" },
  { label: "Impersonation Watch", path: "/app/module/impersonation-watch", icon: "user" },
  { label: "Doxxing Defense", path: "/app/module/doxxing-defense", icon: "pin" },
  { label: "Account Monitor", path: "/app/module/account-monitor", icon: "activity" },
  { label: "Threat Map", path: "/app/module/threat-map", icon: "map" },
  { label: "Safety Plan", path: "/app/module/safety-plan", icon: "plan" },
  { label: "Trusted Circle", path: "/app/module/trusted-circle", icon: "users" },
  { label: "Incident Log", path: "/app/module/incident-log", icon: "file" },
  { label: "Legal Resources", path: "/app/module/legal-resources", icon: "scale" },
  { label: "Learning Hub", path: "/app/module/learning-hub", icon: "learn" },
  { label: "Integrations", path: "/app/module/integrations", icon: "link" },
  { label: "Settings", path: "/app/module/settings", icon: "settings" },
];

function ThemeButton({ theme, setTheme }: { theme: Theme; setTheme: (v: Theme) => void }) {
  return <button className="icon-button" onClick={() => setTheme(theme === "light" ? "dark" : "light")} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
    <Icon name={theme === "light" ? "moon" : "sun"} />
  </button>;
}

function AppShell() {
  const { theme, setTheme, language, setLanguage } = usePreferences();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  return <div className="app-shell">
    <aside className={`sidebar ${open ? "is-open" : ""}`}>
      <div className="sidebar-top"><Logo/><button className="mobile-close" onClick={() => setOpen(false)} aria-label="Close navigation"><Icon name="close"/></button></div>
      <Link className="sidebar-home" to="/"><Icon name="home" size={17}/><span>Home</span><Icon name="arrow" size={14}/></Link>
      <p className="nav-label">Protection suite <span>19</span></p>
      <nav className="module-nav" aria-label="MEDUSA modules">
        {modules.map((item) => <NavLink end={item.path === "/app"} key={item.path} to={item.path} className={({ isActive }) => isActive ? "active" : ""}>
          <Icon name={item.icon}/><span>{item.label}</span>
        </NavLink>)}
      </nav>
      <div className="privacy-card"><span className="privacy-icon"><Icon name="lock" size={17}/></span><div><strong>Privacy controls</strong><small>Designed for private use</small></div></div>
    </aside>
    {open && <button className="sidebar-scrim" onClick={() => setOpen(false)} aria-label="Close menu"/>}
    <main className="app-main">
      <header className="topbar">
        <button className="mobile-menu icon-button" onClick={() => setOpen(true)} aria-label="Open navigation"><Icon name="menu"/></button>
        <div className="mobile-brand"><Logo compact/></div>
        <div className="topbar-tools">
          <label className="language"><span className="sr-only">Language</span><select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label>
          <ThemeButton theme={theme} setTheme={setTheme}/>
          <button className="icon-button notification" aria-label="Notifications"><Icon name="bell"/><i/></button>
          <button className="avatar" aria-label="Open profile">AM</button>
        </div>
      </header>
      <Outlet/>
    </main>
  </div>;
}

function ShieldVisual() {
  return <div className="shield-scene" aria-label="Translucent protective digital shield illustration" role="img">
    <div className="orbit orbit-one"/><div className="orbit orbit-two"/>
    {[0,1,2,3,4,5,6].map((i) => <i key={i} className={`particle p${i}`}/>)}
    <img className="hero-shield hero-shield-image" src={heroGuardian} alt=""/>
    <div className="floating-card fc-one"><span><Icon name="shield" size={18}/></span><div><small>Identity protection</small><strong>Feature preview</strong></div><i>Explore</i></div>
    <div className="floating-card fc-two"><span><Icon name="spark" size={18}/></span><div><small>AI analysis</small><strong>Demo interface</strong></div></div>
  </div>;
}

function Landing() {
  const { theme, setTheme, language, setLanguage } = usePreferences();
  return <div className="landing">
    <nav className="landing-nav"><Logo/><div className="landing-links"><a href="#">Home</a><Link to="/app">Dashboard</Link><a href="#platform">Platform</a><a href="#safety">Safety</a><a href="#mission">Our mission</a></div><div className="landing-actions"><label className="language landing-language"><span className="sr-only">Language</span><select aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as Language)}><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></label><ThemeButton theme={theme} setTheme={setTheme}/><Link className="button small" to="/app">Dashboard <Icon name="arrow" size={16}/></Link></div></nav>
    <section className="hero">
      <div className="mesh mesh-one"/><div className="mesh mesh-two"/>
      <div className="hero-copy">
        <div className="eyebrow"><i/><span>Smart online safety for women</span></div>
        <h1>Your Identity.<br/>Your Safety.<br/><em>Your Power.</em></h1>
        <p>Spot online abuse. Save proof. Get clear help. Your privacy comes first.</p>
        <div className="hero-actions"><Link to="/app" className="button">Get started <Icon name="arrow"/></Link><Link to="/app/attack-chain" className="glass-button"><span><Icon name="spark" size={17}/></span>See how it works</Link></div>
        <div className="trust-row"><div className="faces"><i>01</i><i>02</i><i>03</i><i>04</i></div><div><strong>Designed for safer digital lives</strong><span><b>◆</b> Privacy-first product vision</span></div></div>
      </div>
      <ShieldVisual/>
    </section>
    <section id="platform" className="feature-strip">
      <div><span><Icon name="eye"/></span><strong>Spot</strong><p>Find signs of online harm</p></div>
      <div><span><Icon name="network"/></span><strong>Understand</strong><p>See how events may connect</p></div>
      <div><span><Icon name="vault"/></span><strong>Save</strong><p>Keep your proof in one place</p></div>
      <div><span><Icon name="heart"/></span><strong>Recover</strong><p>Find help and next steps</p></div>
    </section>
    <section id="safety" className="landing-section">
      <div className="section-heading"><span>One safe space</span><h2>See the <em>whole picture.</em></h2><p>MEDUSA brings your safety tools together. Each step is clear and easy to follow.</p></div>
      <div className="preview-grid">
        <article className="preview-card detection-preview"><div className="card-kicker"><span><Icon name="scan"/></span>AI Detection Centre</div><h3>Know what’s real.<br/>Know what to do.</h3><div className="scan-line"/><div className="mini-result"><span className="status safe"><Icon name="spark" size={14}/></span><div><strong>Example result</strong><small>Analysis interface preview</small></div><b>Demo</b></div></article>
        <article className="preview-card chain-preview"><div className="card-kicker"><span><Icon name="network"/></span>Attack-Chain Intelligence</div><h3>See the pattern,<br/>not just the incident.</h3><div className="mini-nodes"><i/><i/><i/><i/><svg viewBox="0 0 300 90"><path d="M20 45C75 5 95 75 150 45s70-35 130 0"/></svg></div></article>
        <article className="preview-card support-preview"><div className="card-kicker"><span><Icon name="heart"/></span>Recovery Centre</div><h3>You don’t have to<br/>navigate it alone.</h3><div className="support-pills"><span>Personal safety plan</span><span>Trauma-informed support</span><span>Legal guidance</span></div></article>
      </div>
    </section>
    <footer id="mission"><Logo/><p>Safety is a right. Technology should protect it.</p><span>© 2026 MEDUSA · Privacy by design</span></footer>
  </div>;
}

function PageHeader({ eyebrow, title, text, actions }: { eyebrow?: string; title: string; text: string; actions?: ReactNode }) {
  return <div className="page-header"><div>{eyebrow && <span className="page-eyebrow">{eyebrow}</span>}<h1>{title}</h1><p>{text}</p></div>{actions && <div className="page-actions">{actions}</div>}</div>;
}

function Stat({ icon, label, value, note, tone = "pink" }: { icon: IconName; label: string; value: string; note: string; tone?: string }) {
  return <article className="stat-card"><span className={`stat-icon ${tone}`}><Icon name={icon}/></span><div><p>{label}</p><strong>{value}</strong><small>{note}</small></div></article>;
}

function Dashboard() {
  return <div className="page dashboard">
    <PageHeader eyebrow="Good morning, Amara" title="Your online safety. All in one place." text="Protect your identity. Save proof. Find support." actions={<><button className="soft-button"><Icon name="plan" size={17}/> Safety plan</button><Link className="button small" to="/app/detection"><Icon name="scan" size={17}/> Open scan demo</Link></>}/>
    <div className="protection-banner"><div className="protection-emblem"><Icon name="shield" size={30}/><i/></div><div><span className="live-pill"><i/>Product overview</span><h2>Your safety tools are ready</h2><p>Choose a tool below. Start when you are ready.</p></div><div className="banner-metric"><span>Experience</span><strong>19 connected modules</strong></div><Link to="/app/module/identity-shield" className="round-arrow" aria-label="View identity shield"><Icon name="arrow"/></Link></div>
    <div className="stat-grid"><Stat icon="file" label="Incident reports" value="3" note="Sample records"/><Stat icon="vault" label="Evidence items" value="28" note="Sample records" tone="rose"/><Stat icon="eye" label="Pending review" value="2" note="Needs attention" tone="plum"/><Stat icon="users" label="Trusted contacts" value="4" note="Example circle" tone="soft"/></div>
    <div className="dashboard-grid">
      <article className="panel activity-panel"><div className="panel-title"><div><span className="page-eyebrow">Example intelligence</span><h2>Protection activity</h2></div><select aria-label="Activity period"><option>Last 7 days</option><option>Last 30 days</option></select></div><div className="chart-wrap"><div className="chart-y"><span>20</span><span>15</span><span>10</span><span>5</span><span>0</span></div><div className="chart"><span/><span/><span/><span/><span/><svg viewBox="0 0 650 190" preserveAspectRatio="none"><defs><linearGradient id="chartfill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#EC4899" stopOpacity=".42"/><stop offset="1" stopColor="#EC4899" stopOpacity="0"/></linearGradient></defs><path className="area" d="M0 160 C55 150 65 100 125 110 S210 145 260 88 S340 120 395 72 S480 115 525 48 S600 80 650 22 L650 190H0Z"/><path className="line" d="M0 160 C55 150 65 100 125 110 S210 145 260 88 S340 120 395 72 S480 115 525 48 S600 80 650 22"/></svg><div className="chart-labels"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div></div></div></article>
      <article className="panel recent-panel"><div className="panel-title"><div><span className="page-eyebrow">Timeline</span><h2>Recent activity</h2></div><button className="link-button">View all</button></div><div className="timeline">
        <div><span className="timeline-icon safe"><Icon name="check" size={15}/></span><p><strong>Full identity scan complete</strong><small>8 connected accounts · 08:42</small></p></div>
        <div><span className="timeline-icon warning"><Icon name="eye" size={15}/></span><p><strong>Impersonation reviewed</strong><small>Instagram · Yesterday</small></p></div>
        <div><span className="timeline-icon pink"><Icon name="vault" size={15}/></span><p><strong>Evidence encrypted</strong><small>4 new items · Mon</small></p></div>
        <div><span className="timeline-icon plum"><Icon name="users" size={15}/></span><p><strong>Trusted contact updated</strong><small>Safety circle · Sun</small></p></div>
      </div></article>
    </div>
    <div className="section-row"><div><span className="page-eyebrow">Recommended for you</span><h2>Simple steps to stay safer</h2></div><button className="link-button">View all recommendations <Icon name="arrow" size={15}/></button></div>
    <div className="recommend-grid"><article><span><Icon name="user"/></span><div><small>2 min setup</small><h3>Check your public profiles</h3><p>See what other people can find about you.</p><Link to="/app/module/identity-shield">Start check <Icon name="arrow" size={15}/></Link></div></article><article><span><Icon name="users"/></span><div><small>Safety essential</small><h3>Add people you trust</h3><p>Choose people you can contact when you need help.</p><Link to="/app/module/trusted-circle">Add contacts <Icon name="arrow" size={15}/></Link></div></article><article><span><Icon name="learn"/></span><div><small>5 min guide</small><h3>Learn to spot fake content</h3><p>Learn simple signs of fake images and audio.</p><Link to="/app/module/learning-hub">Learn more <Icon name="arrow" size={15}/></Link></div></article></div>
  </div>;
}

function Detection() {
  const [file, setFile] = useState<string | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const run = () => { setAnalysing(true); setTimeout(() => setAnalysing(false), 1800); };
  return <div className="page">
    <PageHeader eyebrow="MEDUSA Intelligence Demo" title="AI Detection Centre" text="Try a sample content check. This is only a demo." actions={<span className="secure-chip"><Icon name="lock" size={15}/> Interface preview</span>}/>
    <div className="detection-layout">
      <article className="panel upload-panel"><div className="detection-artwork"><img src={aiDetectionArtwork} alt="Layered digital shield protecting an image during a content check"/></div><div className="panel-title"><div><span className="page-eyebrow">New analysis</span><h2>What do you want to check?</h2></div></div><div className="type-tabs"><button className="active">Image</button><button>Video</button><button>Audio</button><button>Message</button></div>
        <label className="dropzone"><input type="file" accept="image/*,video/*,audio/*" onChange={(e) => setFile(e.target.files?.[0]?.name || null)}/><span><Icon name="upload"/></span><strong>{file || "Drop a file here"}</strong><p>{file ? "Ready for private analysis" : "or choose a file · up to 100MB"}</p></label>
        <div className="privacy-note"><Icon name="lock" size={16}/><span><strong>Demonstration only.</strong> Your file is not uploaded or checked.</span></div>
        <button className="button full" disabled={!file || analysing} onClick={run}>{analysing ? <><i className="spinner"/>Running demonstration…</> : <><Icon name="spark" size={18}/>Preview analysis flow</>}</button>
      </article>
      <article className="panel result-panel"><div className="analysis-visual"><div className={`analysis-ring ${analysing ? "analysing" : ""}`}><span>{analysing ? "…" : "98"}<small>{analysing ? "" : "%"}</small></span></div><i/><i/><i/></div><span className="result-status"><Icon name="spark" size={15}/>Example result</span><h2>Sample result</h2><p>These sample scores show how a result may look.</p><div className="confidence-bars"><div><span>Visual integrity <b>99%</b></span><i><em style={{width:"99%"}}/></i></div><div><span>Metadata consistency <b>96%</b></span><i><em style={{width:"96%"}}/></i></div><div><span>AI generation likelihood <b>4%</b></span><i><em className="low" style={{width:"4%"}}/></i></div></div><button className="soft-button full">Explore result layout</button></article>
    </div>
    <div className="section-row"><div><span className="page-eyebrow">Analysis history</span><h2>Your recent checks</h2></div><button className="link-button">View all</button></div>
    <div className="history-row">{["profile-photo.jpg","voice-message.m4a","screenshot-04.png"].map((name,i)=><article key={name}><span className={`file-thumb f${i}`}><Icon name={i===1?"activity":"file"}/></span><div><strong>{name}</strong><small>{i===0?"Sample result · Image":i===1?"Sample result · Audio":"Sample result · Message"}</small></div><span className={i===2?"status-dot amber":"status-dot green"}/></article>)}</div>
  </div>;
}

const attackNodes = [
  { x: 8, y: 44, label: "Initial contact", sub: "Unknown account", icon: "user" as IconName },
  { x: 30, y: 22, label: "Social engineering", sub: "Trust manipulation", icon: "spark" as IconName },
  { x: 52, y: 46, label: "Identity exposure", sub: "Personal data found", icon: "eye" as IconName },
  { x: 72, y: 20, label: "Impersonation", sub: "Fake profile created", icon: "user" as IconName },
  { x: 87, y: 55, label: "Harassment", sub: "Cross-platform", icon: "activity" as IconName },
];

function AttackChain() {
  const [selected, setSelected] = useState(3);
  return <div className="attack-page">
    <div className="attack-head"><div><span className="dark-eyebrow"><i/>Flagship intelligence workspace</span><h1>Digital Abuse <em>Attack-Chain</em></h1><p>See how separate events may be linked.</p></div><div className="attack-actions"><span><i/>Scenario demonstration</span><button><Icon name="file" size={17}/> Export intelligence</button></div></div>
    <div className="attack-stats"><div><span>Active chain</span><strong>05 stages</strong></div><div><span>Risk trajectory</span><strong className="hot">Elevated ↑</strong></div><div><span>Platforms observed</span><strong>04</strong></div><div><span>First detected</span><strong>12 days ago</strong></div></div>
    <div className="chain-workspace">
      <div className="chain-canvas"><div className="canvas-top"><span>Sample case #MD-2026-0419</span><div><button aria-label="Zoom out">−</button><button aria-label="Zoom in">+</button></div></div><div className="grid-glow"/><svg className="connections" viewBox="0 0 1000 440" preserveAspectRatio="none"><defs><linearGradient id="lineg"><stop stopColor="#F472B6"/><stop offset=".55" stopColor="#EC4899"/><stop offset="1" stopColor="#F9A8D4"/></linearGradient></defs><path d="M90 230 C180 230 225 110 310 110 S430 240 520 240 630 100 720 100 790 280 870 280" /><path className="pulse" d="M90 230 C180 230 225 110 310 110 S430 240 520 240 630 100 720 100 790 280 870 280"/></svg>
        {attackNodes.map((n,i)=><button key={n.label} onClick={()=>setSelected(i)} className={`attack-node ${selected===i?"selected":""}`} style={{left:`${n.x}%`,top:`${n.y}%`}}><span><Icon name={n.icon}/><i>{i+1}</i></span><strong>{n.label}</strong><small>{n.sub}</small></button>)}
        <div className="ai-insight"><span><Icon name="spark" size={17}/></span><p><strong>Sample AI insight</strong>These events may be part of the same pattern. <b>This is sample data.</b></p></div>
      </div>
      <aside className="intel-panel"><div className="intel-title"><span>Stage {selected+1} intelligence</span><button aria-label="Close details">×</button></div><div className="intel-icon"><Icon name={attackNodes[selected].icon} size={27}/></div><h2>{attackNodes[selected].label}</h2><span className="risk-chip">High relevance</span><p>This event may be linked to the same pattern.</p><div className="evidence-list"><span>Correlated evidence <b>04</b></span><div><Icon name="file" size={16}/><p><strong>Account screenshot</strong><small>Instagram · 14:32</small></p></div><div><Icon name="activity" size={16}/><p><strong>Message pattern</strong><small>Cross-platform · 14:41</small></p></div><div><Icon name="map" size={16}/><p><strong>Network signal</strong><small>Matched identifier</small></p></div></div><button className="intel-button">Open full evidence <Icon name="arrow" size={16}/></button></aside>
    </div>
  </div>;
}

function Vault() {
  const [locked, setLocked] = useState(false);
  const files = [
    ["Screenshot","Instagram profile","Today · 14:32","image"],
    ["Message export","Conversation thread","Yesterday · 21:08","message"],
    ["Audio recording","Voice message","Apr 18 · 09:14","audio"],
    ["Web capture","Impersonation page","Apr 16 · 18:45","web"],
  ];
  return <div className="page">
    <PageHeader eyebrow="Evidence management concept" title="Evidence Vault" text="Sort, review, and export your online evidence." actions={<><button className="soft-button" onClick={()=>setLocked(!locked)}><Icon name="lock" size={17}/>{locked?"Unlock preview":"Lock preview"}</button><button className="button small"><Icon name="upload" size={17}/>Add sample</button></>}/>
    <div className={`vault-banner ${locked?"is-locked":""}`}><div className="vault-artwork"><img src={evidenceVaultArtwork} alt="Secure digital evidence box protected by a shield lock"/></div><div className="vault-lock"><Icon name="lock" size={27}/><i/></div><div className="vault-banner-copy"><span className="live-pill"><i/>{locked?"Preview locked":"Interface demonstration"}</span><h2>{locked?"Preview locked":"Your evidence, kept in one place"}</h2><p>Demo only. No files are uploaded or saved.</p></div><div className="vault-count"><strong>28</strong><span>sample items</span></div></div>
    <div className="vault-toolbar"><div className="search-box"><Icon name="scan" size={17}/><input aria-label="Search evidence" placeholder="Search your evidence…"/></div><div><button className="filter active">All items <span>28</span></button><button className="filter">Images</button><button className="filter">Messages</button><button className="filter">Audio</button></div></div>
    <div className="file-grid">{files.map(([title,sub,date,type],i)=><article className="file-card" key={title}><div className={`file-preview ${type}`}><Icon name={type==="audio"?"activity":type==="message"?"file":type==="web"?"link":"eye"} size={28}/><span><Icon name="lock" size={13}/></span></div><div className="file-info"><small>EV-00{28-i}</small><h3>{title}</h3><p>{sub}</p><span>{date}</span></div><button aria-label={`More options for ${title}`}>•••</button><div className="verified"><Icon name="spark" size={13}/>Sample evidence card</div></article>)}</div>
  </div>;
}

function Recovery() {
  const [mood, setMood] = useState("Steady");
  return <div className="page recovery">
    <PageHeader eyebrow="Your pace. Your choices." title="Recovery Centre" text="Find clear next steps and people who can help." actions={<span className="secure-chip"><Icon name="heart" size={15}/>Trauma-informed</span>}/>
    <div className="recovery-hero"><div className="recovery-hero-copy"><span className="page-eyebrow">A quick check-in</span><h2>How are you feeling today?</h2><p>Only you can see this choice.</p><div className="moods">{["Overwhelmed","Uncertain","Steady","Stronger"].map((m)=><button className={mood===m?"active":""} onClick={()=>setMood(m)} key={m}>{m}<i/></button>)}</div></div><div className="recovery-artwork"><img src={recoverySupportArtwork} alt="Woman surrounded by a calm and supportive circle"/><div className="recovery-artwork-note"><span><Icon name="heart" size={18}/></span><div><strong>Take a moment</strong><small>Breathe in · 4 seconds</small></div></div></div></div>
    <div className="recovery-grid"><article className="recovery-card featured"><span><Icon name="plan"/></span><small>Your next step</small><h3>Continue your safety plan</h3><p>You have finished three of five sample steps.</p><div className="progress"><i><em/></i><b>60%</b></div><button className="button small">Continue plan <Icon name="arrow" size={15}/></button></article><article className="recovery-card"><span><Icon name="users"/></span><small>People you trust</small><h3>Your support circle</h3><p>Keep your trusted contacts in one place.</p><div className="support-avatars"><i>LK</i><i>MN</i><button>+</button></div><button className="link-button">Manage sample contacts <Icon name="arrow" size={14}/></button></article><article className="recovery-card"><span><Icon name="scale"/></span><small>Know your options</small><h3>Practical & legal guidance</h3><p>Find useful information for your location.</p><ul><li><Icon name="check" size={13}/>Documenting incidents</li><li><Icon name="check" size={13}/>Reporting platform abuse</li><li><Icon name="check" size={13}/>Finding local support</li></ul><button className="link-button">Explore resources <Icon name="arrow" size={14}/></button></article></div>
    <div className="support-line"><span><Icon name="heart"/></span><div><strong>Need immediate support?</strong><p>You deserve help. Connect to confidential resources in your region.</p></div><button className="soft-button">Find support now</button></div>
  </div>;
}

function ModulePage() {
  const { slug = "" } = useParams();
  const module = useMemo(() => modules.find((m)=>m.path.endsWith(slug)) || modules[5],[slug]);
  return <div className="page module-page">
    <PageHeader eyebrow="MEDUSA Protection Suite" title={module.label} text={`See how ${module.label} can help you.`} actions={<button className="button small"><Icon name="spark" size={17}/>Preview check</button>}/>
    <div className="module-hero"><div className="module-symbol"><Icon name={module.icon} size={38}/><i/><i/></div><div><span className="live-pill"><i/>Feature demonstration</span><h2>Explore {module.label.toLowerCase()}.</h2><p>See your signals. Understand the risk. Choose a clear next step.</p><button className="soft-button">View feature details <Icon name="arrow" size={15}/></button></div></div>
    <div className="stat-grid"><Stat icon="shield" label="Feature status" value="Preview" note="Concept interface"/><Stat icon="activity" label="Sample signals" value="1,284" note="Illustrative data" tone="rose"/><Stat icon="check" label="Example actions" value="0" note="Demonstration" tone="soft"/></div>
    <div className="panel empty-insight"><span><Icon name="spark" size={24}/></span><div><span className="page-eyebrow">MEDUSA AI insight</span><h2>Clear steps. No confusion.</h2><p>MEDUSA turns complex signals into short, useful guidance.</p></div></div>
  </div>;
}

function NotFound() {
  return <div className="not-found"><Logo/><span>404</span><h1>This path is protected, but not found.</h1><p>Let’s return you to your MEDUSA overview.</p><Link className="button" to="/app">Return to dashboard</Link></div>;
}

export const router = createBrowserRouter([
  {
    Component: RootLayout,
    children: [
      { path: "/", Component: Landing },
      { path: "/app", Component: AppShell, children: [
        { index: true, Component: Dashboard },
        { path: "detection", Component: Detection },
        { path: "attack-chain", Component: AttackChain },
        { path: "vault", Component: Vault },
        { path: "recovery", Component: Recovery },
        { path: "module/:slug", Component: ModulePage },
      ]},
      { path: "*", Component: NotFound },
    ],
  },
]);
