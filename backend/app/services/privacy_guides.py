"""Versioned audit categories and official operator documentation."""

AUDIT = {
    "profiles": "Review who can see your profile, posts, tags and contact details.",
    "location": "Check live location, shared maps, family groups and automatic location tags.",
    "security": "Review passwords, two-step verification and account recovery methods.",
    "sessions": "Review signed-in devices and active sessions from a safer device if available.",
    "apps": "Review connected apps and their account access.",
    "permissions": "Review device permissions for location, microphone, camera and contacts.",
    "cloud": "Check shared cloud storage, family accounts, albums and backups.",
    "metadata": "Review location and device details embedded in photographs before sharing.",
    "contact": "Review who can message you and consider muting, blocking or reporting if safe.",
    "compromise": "Record unfamiliar account changes and use the platform's recovery page.",
    "tracking": "Record observations you are comfortable saving and consider help making a safety plan.",
}
GUIDES = (
    ("Safety Net Project", "https://www.techsafety.org/resources-survivors/technology-safety-plan",
     "Consider using a safer device. Think through how changes to shared access or location sharing could be noticed before taking action."),
    ("Facebook and Instagram", "https://en-gb.facebook.com/business/learn/lessons/scammer-protection",
     "In Accounts Center, open Password and security and review Where you're logged in. Review profile visibility in the app's privacy settings."),
    ("WhatsApp", "https://faq.whatsapp.com/1376344666327568",
     "Review Linked devices and who can see your profile. In chats where you chose to share live location, review whether sharing is still active."),
    ("TikTok", "https://support.tiktok.com/en/account-and-privacy/account-privacy-settings/activity-status-on-tiktok",
     "Open Profile, then Settings and privacy. Review Activity status under Privacy and decide whether mutual followers should see when you are active."),
    ("Google Account", "https://support.google.com/accounts/answer/3067630",
     "Open Security & sign-in and Manage all devices. Review device and session details before deciding whether to sign out."),
)
