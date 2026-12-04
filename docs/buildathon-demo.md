# MEDUSA Buildathon demonstration

Run this demonstration on your local machine. Use an ordinary browser window dedicated to the exercise. Every account, message, URL and file in the exercise is fictional.

## Rehearse

```powershell
docker compose up -d --build --wait
Set-Location frontend
npm.cmd ci
$env:MEDUSA_E2E_BROWSER='msedge'
$env:MEDUSA_E2E_PWA='1'
npm.cmd run test:e2e -- attack-chain.spec.ts offline.spec.ts prevention.spec.ts advanced-detection.spec.ts release.spec.ts
```

Open <http://localhost:5173>. The runs create and remove their own fictional accounts. Use a separate temporary browser profile for a live presentation, because browser downloads and encrypted vault records can remain after account deletion.

## Seven-minute walkthrough

| Time | What to show | What to say |
| --- | --- | --- |
| 0:00–0:45 | Create a fictional account and add a case titled **Fictional art club incident**. Add the first unwanted contact and reported impersonation incidents. | The dashboard shows the account's own activity. The case starts empty. |
| 0:45–1:45 | Create a vault with a demonstration-only passphrase. Save a text item titled **Fictional chat record** with the text **Fictional evidence kept on the device.** Link it to the case and verify integrity. | The original stays encrypted in this browser. A matching hash supports byte comparison. |
| 1:45–3:00 | Analyze **Pay me or I will post the recording.** using local harassment rules. Accept the blackmail cue and dismiss the coercion suggestion for the exercise. Record the same fictional platform handle `@fictional-observation` on two incidents, run the case graph, and confirm or reject a suggestion. | The detector suggests cues. A human reviews them, and the graph preserves that review. A shared identifier is an observation with limited context. |
| 3:00–4:15 | Open Reporting, choose the two incidents and review a selected dossier. Export JSON or print to PDF. Show official reporting guidance. | The user selects what to include and controls whether to share the result. The app submits nothing externally. |
| 4:15–5:15 | Save a recovery checklist action, then show Identity Firewall highlighting `fictional@example.org` locally. Open the Academy and complete the online harassment quiz. | The user decides what to save. The prevention tools provide guidance and leave external settings unchanged. |
| 5:15–6:30 | Download the public library. In the same authenticated tab, open the vault again and unlock it. Open a recovery draft and choose its case while connected. Disable network connectivity, verify local evidence, and save a draft change. Reload offline to show the restricted workspace. | A signed-in tab can keep working with its vault. A fresh offline startup only exposes public downloads and local tools. Server analysis requires a connection. |
| 6:30–7:00 | Reconnect and sign in. Open a linked draft and request synchronization when ready. Demonstrate Quick Exit. | Synchronization is user-initiated. Quick Exit clears sensitive views, and browser or device traces can remain. |

If the scanner is demonstrated, use a fictional or appropriately licensed face image. Keep the experimental model status visible and explain that the result is a model signal. The automated rehearsal uses generated geometry to exercise the real inference path.

## Close the exercise

Stop recording before opening other browser tabs. The automated rehearsal removes its own accounts. For a separate manual account, use the authenticated account-deletion API in the API contract before signing out. Remove fictional exports and the demonstration browser profile through normal browser and operating-system controls. Leave the MEDUSA PostgreSQL volume in place.
