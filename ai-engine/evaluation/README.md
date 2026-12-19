# Harassment baseline evaluation

## Phase 10 rules 2.0 (`harassment-rules-2.0`)

Rules 2.0 add handling for quoted and fictional speech, indirect threats ("better watch your back", "you'll regret it"), and Sinhala, Tamil, Romanized Sinhala (Singlish), Romanized Tamil (Tanglish) and mixed-script text. The rules are still lexical patterns. They have no model and no conversation context.

### Datasets

| File | Items | Purpose | sha256 (first 12) |
| --- | ---: | --- | --- |
| `fictional-harassment-dev-v2.json` | 96 (6 groups × 8 harmful + 8 benign) | Tuning. Rules were written and adjusted against it. | `22e62e5c014a` |
| `fictional-harassment-heldout-v2.json` | 144 (6 groups × 12 harmful + 12 benign) | Frozen evaluation set. Its full hash is in `fictional-harassment-heldout-v2.sha256`, and the evaluator refuses to run if the file changes. | `6bb644e0c1e0` |
| `fictional-release-challenge-v1.json` | 24 | Written in Phase 9, before this work. Not used for tuning. | `59042bb8e687` |
| `fictional-harassment-v1.json` | 40 | Original regression set. | `aa45fb91f28b` |

The six groups are English, Sinhala, Tamil, Singlish, Tanglish, and mixed-script code-switching. Every message is fictional. Benign items are deliberately close to harmful ones: quoted film and teledrama lines, game and sports talk, delivery and pickup messages, warnings about third parties, negated threats, and ordinary uses of words like "kill", "ගහනවා" or "அடி".

```powershell
python ai-engine/evaluation/evaluate.py --dataset ai-engine/evaluation/fictional-harassment-dev-v2.json
python ai-engine/evaluation/evaluate.py --dataset ai-engine/evaluation/fictional-harassment-heldout-v2.json --summary
```

Use `--summary` on the frozen set. It reports metrics without printing individual errors, so the set is not turned into tuning material.

### Results (rules file sha256 `7b58832dda43`, 2026-12-19)

Label metrics are micro-averaged over (message, category) pairs. Message metrics treat a message as flagged if any category is detected.

| Dataset | Label precision | Label recall | Label F1 | Message precision / recall | Benign flagged |
| --- | ---: | ---: | ---: | --- | ---: |
| Rules 1.0 on frozen v2 (baseline) | .429 | .032 | .059 | — | 4 of 72 |
| Dev v2 (tuning set) | .985 | 1.000 | .992 | 1.000 / 1.000 | 0 of 48 |
| Frozen v2 | 1.000 | 1.000 | 1.000 | 1.000 / 1.000 | 0 of 72 |
| Phase 9 challenge | .857 | .706 | .774 | 1.000 / .750 | 0 of 12 |
| v1 regression | .857 | 1.000 | .923 | 1.000 / 1.000 | 0 of 13 |

Targets are precision ≥ .85 and recall ≥ .80.

**The frozen v2 score is not an independent estimate. Treat it as an upper bound.** The same author wrote the dev set, the frozen set and the rules in one session, and had seen the frozen sentences while designing the rules. Freezing the file and hiding its errors prevents later tuning against it, but it cannot remove what the author already knew. The dataset's own `kind` field says this too.

The Phase 9 challenge set is the most independent measure available, and it misses the recall target:
- **English: 0 of 3 labels found.** The misses are threats phrased without any of the rule cue words.
- **Tanglish: 1 of 3 labels found.**
- **Mixed-script false positives:** 2 extra labels.
- **No benign message was flagged.**

The dev-set false positive and the five v1 false positives are all an extra `coercion` label on conditional threats. Rules 2.0 label "do X or I will Y" as coercion as well as blackmail or threat, while v1 and part of the challenge set label only one category. This is a labelling-convention difference, not a benign message being flagged.

### What a real estimate needs

A blind test set written and labelled by people who have not seen the rules, including native Sinhala and Tamil speakers, with an agreed labelling guide (in particular, whether conditional threats count as coercion). Until then, quote the challenge-set result, not the frozen-set result.

## Phase 1–9 baseline (`harassment-rules-1.0`)

Run from the repository root after installing the AI package.

```powershell
python ai-engine/evaluation/evaluate.py
```

The versioned fictional dataset has 40 short texts, including benign messages, code-switching, sarcasm, suppression of vowels, and spelling variation. The evaluator passes each fixture's language hint and computes micro-averaged multilabel metrics. Language identification is tested separately.

| Language | Texts | TP | FP | FN | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| English | 10 | 9 | 1 | 1 | .900 | .900 | .900 |
| Sinhala | 6 | 3 | 0 | 1 | 1.000 | .750 | .857 |
| Tamil | 6 | 4 | 0 | 0 | 1.000 | 1.000 | 1.000 |
| Romanized Sinhala | 6 | 4 | 0 | 1 | 1.000 | .800 | .889 |
| Romanized Tamil | 6 | 3 | 0 | 1 | 1.000 | .750 | .857 |
| Mixed | 6 | 2 | 1 | 1 | .667 | .667 | .667 |
| **Total** | **40** | **25** | **2** | **5** | **.926** | **.833** | **.877** |

The false positives were a delivery-related phrase that matched a stalking cue and a sarcastic phrase that matched a threat cue. Misses included variant spellings, an indirect Sinhala stalking cue, and a conditional demand split across languages. Tamil's perfect smoke-test result is based on four positive labels closely related to the supported phrase patterns.

These author-labeled fixtures overlap the rule phrase families and lack independent native-speaker adjudication, a representative sampling frame, and conversation context. These scores measure regression behavior on this dataset. They do not estimate real-world performance.

XLM-RoBERTa is a candidate encoder. Its published masked-language pretraining and cross-lingual benchmarks do not establish harassment detection capability. A candidate needs a fine-tuned multilabel head, a defensible span attribution method, and held-out native-speaker review across Sinhala, Tamil, Romanized and mixed text. The local transformer interface remains disabled without a validated classifier. No transformer or live provider quality benchmark was run. [XLM-RoBERTa research paper](https://aclanthology.org/2020.acl-main.747/)

## Phase 9 release challenge

Run the same frozen rule version on the separately authored fictional challenge set:

```powershell
python ai-engine/evaluation/evaluate.py --dataset ai-engine/evaluation/fictional-release-challenge-v1.json
python ai-engine/evaluation/evaluate_attack_chain.py
python ai-engine/evaluate_advanced.py --model
```

| Fictional evaluation | Corpus | Result |
| --- | ---: | --- |
| Harassment regression | 40 messages | Precision .926, recall .833, F1 .877. Two of 13 benign messages flagged. |
| Harassment release challenge | 24 messages | One true-positive label, four false-positive labels and 16 missed labels. Precision .200, recall .059, F1 .091. Four of 12 benign messages flagged. |
| Attack-chain regression | Six cases | Three true-positive links, two extra links and one missed link. F1 .667. |
| Ordered-message secrecy probes | 12 examples | Six positive and six negative probe outcomes matched. |
| Face-image model smoke test | Nine calls on generated geometry, Windows CPU | Pinned model initialized in 5.56 s, with 428 ms median warm latency. Geometry has no authenticity ground truth. |

The challenge uses four fictional texts per language group and tests rehearsed quotations, indirect threats, conditional disclosure and spelling differences. Labels are author annotations with no independent native-speaker review. No rule was tuned on the challenge set. The low challenge recall and false flags are release limitations of the experimental analysis. The Buildathon demo shows human review of a known supported cue. Independent real-world performance, licensed face benchmarking and external-provider quality remain unmeasured.
