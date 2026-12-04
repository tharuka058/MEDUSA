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
