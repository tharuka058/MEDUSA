# Harassment baseline evaluation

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
