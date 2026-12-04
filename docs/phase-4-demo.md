# Phase 4 fictional attack-chain exercise

Use a fictional account and one case. Create the following incidents on the same reported channel.

| Incident | Type | Date |
| --- | --- | --- |
| First unwanted message | Unwanted contact | 1 January |
| Report of possible identity misuse | Impersonation | 4 January |
| Repeated unwanted message | Unwanted contact | 5 January |
| Possible blackmail message | Other | 6 January |
| Unrelated administrative memo | Other | 6 January |

1. Open the case graph, select each of the first two incidents, and add the same fictional handle. Use a fictional platform name.
2. In **AI Detection**, choose the case and the possible blackmail incident. Analyze the fictional excerpt “Pay me or I will post the recording.” Accept the blackmail suggestion and reject the coercion suggestion, then save the review.
3. Run attack-chain analysis and inspect the shared-identifier edge. Confirm that edge, then reject the repeated-contact suggestion if the supplied context does not support keeping it.
4. Inspect the blackmail-related concern and acknowledge its in-app safety suggestion. Search for the unrelated memo and verify that the records do not link it to the graph.
5. Rerun the analysis. Review states for existing pairs remain intact.

The browser regression creates and removes its own fictional account and exercises the above flow.

```powershell
cd frontend
npm run test:e2e -- attack-chain.spec.ts
```

## Synthetic pair evaluation

From the repository root, run `python ai-engine/evaluation/evaluate_attack_chain.py`. The versioned fixture contains six author-labeled fictional cases. The baseline returned three true positives, two false positives and one false negative, giving **0.600 precision**, **0.750 recall**, and **0.667 F1** at the unordered incident-pair level.

The extra links came from close timing on a busy channel and similar threat labels. The missed link crossed a longer gap without a shared identifier or evidence reference. The dataset measures repeatability and known limitations on a tiny synthetic fixture. It does not validate case linkage or attribution in real-world incidents.
