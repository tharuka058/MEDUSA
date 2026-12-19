# MEDUSA — LangGraph AI Engine Design

**Orchestration Framework:** LangGraph (Python)  
**Image & Text Preprocessing:** OpenCV + OCR (Tesseract / PaddleOCR in bounded worker)  
**Trust Boundary:** Boundary B (Local Preprocessing) -> Boundary C (Consent-Gated External Model Provider)

Phase 3 implements text harassment analysis only. The compiled LangGraph has explicit input, consent, minimization, language, normalization, rules, optional classifier, validation, and review nodes. It uses no checkpointing or tracing. Offset mapping maintains exact substrings of the minimized excerpt. English is the initial baseline. Sinhala, Tamil, Singlish, Tanglish and mixed rules are experimental. Other scripts and ambiguous Latin text may return unknown.

The optional OpenAI adapter is disabled by default and calls only the official Chat Completions endpoint. It submits the approved minimized excerpt and language hint with no tools and requests category and verbatim-quote pairs. The output validator discards the entire optional result if a category or quote fails validation. MEDUSA supplies fixed explanations and safety actions. The graph is bounded to 14 seconds and the optional stage to 10 seconds, with no automatic retry. [OpenAI Chat API reference](https://developers.openai.com/api/reference/resources/chat)

The transformer adapter requires an explicitly supplied fine-tuned classifier. See the [fictional baseline evaluation](../ai-engine/evaluation/README.md) for measured per-language metrics and reported errors. Phase 4 implements deterministic attack-chain linking. OCR and dossier drafting below describe future designs.

---

## 1. Bounded Authority Principles

In alignment with the MEDUSA safety specification and `NIST AI 600-1`:

1. **Constrained Software Roles, Not Autonomous Agents:** Nodes in the LangGraph state machine have **no authority** to send messages, submit police/CERT reports, notify contacts, scrape external private accounts, or modify confirmed case records.
2. **Human-in-the-Loop Approval:** Every AI finding is presented as a **reviewable suggestion** (`suggested`) alongside exact quoted evidence spans, explicit uncertainty, and missing-context warnings. Users accept, edit, or reject suggestions.
3. **No Automated Accusations or Violence Predictions:** Models never declare a real person "guilty" or output numerical probabilities of physical harm/future violence. Severity summaries categorize observed content concerns only.
4. **Graceful Offline / Quota Degradation:** If the external LLM fails, times out, or credits run out, local rule-based heuristics and all non-AI core workflows (capture, encryption, graph editing, dossier export) continue seamlessly.

---

## 2. LangGraph Workflow Architecture

```mermaid
flowchart TD
    Start(["FastAPI Job Dispatch + Active ConsentReceipt"]) --> Privacy["1. Privacy Minimization Node (Strip Direct PII / Handles where unapproved)"]
    Privacy --> Router{"2. Bounded Orchestrator (Route Modality, Enforce Token & Timeout Caps)"}

    Router -->|"Harassment / Coercion Text"| Harass["3a. Multilingual Harassment Node (en / si / ta / mixed)"]
    Router -->|"Attack-Chain Linking"| Intel["3b. Attack-Chain Intelligence Node (Rule Engine + Candidate Links)"]
    Router -->|"Screenshot OCR Triage (Phase 2)"| OCR["3c. OpenCV + OCR Extraction Node (Untrusted Text Sandbox)"]
    Router -->|"Report Draft Prep"| Draft["3d. Dossier Chronology Draft Node (Neutral Factual Summary)"]

    Harass --> Validator["4. Output Validator Node (Pydantic Schema + Citation Check + Injection Guard)"]
    Intel --> Validator
    OCR --> Validator
    Draft --> Validator

    Validator -->|"Valid & Cited"| Return(["5. Return Findings + Uncertainty to User Review UI"])
    Validator -->|"Schema Violation / Unsupported Claim / Injection"| Fallback(["Safe Fallback: Flag Discrepancy & Request Human Review"])
```

---

## 3. Core Modular Workflows

### 3.1 Workflow 1: Multilingual Harassment Detection (`harassment_detection` — MVP Must)
- **Supported Languages:** English (`en`), Sinhala (`si`), Tamil (`ta`), and Singlish/Tanglish mixed inputs (`mixed`).
- **Input:** User-approved text excerpt (`<= 4,000` chars) + optional user context + `ConsentReceipt`.
- **Pipeline Steps:**
  1. `privacy_minimizer`: Masks accidental phone numbers, national ID (NIC) patterns, bank accounts, and unrelated third-party emails before external call, recording reversible placeholder tags locally if needed.
  2. `harassment_analyzer`: Evaluates content for harassment, coercion/extortion, impersonation threats, doxxing threats, or non-consensual sharing threats.
  3. `output_validator`: Enforces that every detected category includes an **exact verbatim substring quote (`supporting_spans`)** present in the input text, an explicit `uncertainty_level` (`low` / `medium` / `high`), and `missing_context` notes.
- **Evaluation Gate (Pre-Release):** Validated against >= 120 balanced synthetic/consented adult test cases (`en`, `si`, `ta`, `mixed`) targeting `precision >= 0.85` and `recall >= 0.80` per language with mixed-language errors reported separately.
- **Phase 10 status:** `harassment-rules-2.0` adds quote and fiction guards, indirect-threat patterns and Sinhala, Tamil, Romanized and mixed vocabulary. It is evaluated on a 96-item dev set and a frozen 144-item set, with the frozen hash checked before each run. On the pre-existing Phase 9 challenge set it reaches precision .857 and recall .706, so the recall gate is **not yet met** on the most independent data available. The frozen-set result (1.000/1.000) is not independent. See `ai-engine/evaluation/README.md`.

### 3.2 Workflow 2: Digital Abuse Attack-Chain Engine (`attack_chain_suggest` — MVP Must)

Phase 4 implements a separate deterministic LangGraph for attack-chain analysis. It loads owner-scoped case records, validates scope and input size, evaluates bounded incident pairs, checks supporting references, and returns suggestions and recorded concerns. It processes incident categories, timestamps, channels, metadata links, reported identifier digests, and accepted or corrected analysis labels. Confirmed relationships suppress duplicate suggestions. Timing and category are weak context. Rule explanations never infer a common sender or predict harm. The prior graph stays available if the workflow times out. External inference is not used by the attack-chain workflow.

Generated edges start as `rule_engine` suggestions. Each stores reference IDs, an explanation, versions, and a review state. User review is explicit, and reruns leave existing pairs alone. Legacy AI suggestions and manual edges retain their source labels in the graph.

See the [fictional scenario and pair evaluation](phase-4-demo.md).

### 3.3 Workflow 3: Evidence OCR & SafeShare Assist (`evidence_ocr_triage` — Phase 2 Should)
- **Local OpenCV + OCR Worker:** Runs inside Boundary B/C container on temporary consented screenshot derivatives (never persisted to disk):
  - OpenCV preprocessing (grayscale, adaptive thresholding, deskew) to improve Sinhala/Tamil/English OCR readability on compressed mobile screenshots.
  - Extracts candidate handles, timestamps, and bounding boxes for **OCR-assisted redaction** in SafeShare.
  - Because OCR can miss identifiers or misread stylized fonts, the UI mandates **human review before SafeShare export**.

### 3.4 Workflow 4: Report Preparation Assistant (`report_draft` — MVP Must)
- **Purpose:** Formats user-confirmed incidents, confirmed graph links, and `evidence_metadata` SHA-256 manifests into an editable, neutral chronological summary tailored for Sri Lanka CERT (`101`), platform moderation forms, or police preparation (`119` / `109`).
- **Mandatory Guardrails:**
  - Explicitly labels `observations` vs `ai_suggestions`.
  - Appends standard limitations notice: *"Timestamps may reflect device clocks; SHA-256 hashes prove integrity since capture, not legal authorship or admissibility."*
  - **Never auto-submits** to any external agency or platform.

---

## 4. Prompt Injection Defense & Output Validator

All uploaded conversations, OCR text, and user-pasted URLs are treated strictly as **untrusted data**:

1. **Structural Isolation:** System instructions specify role boundaries; untrusted text is isolated inside `<untrusted_excerpt>...</untrusted_excerpt>` delimiters.
2. **Zero Tool Access on Analysis Nodes:** Specialist analysis nodes cannot invoke HTTP tools, database writes, email/SMS dispatchers, or file I/O.
3. **Deterministic Python Validator (`OutputValidator`):**
   - Validates strict Pydantic schema (`HarassmentAnalysisOutput`, `RelationshipSuggestionOutput`, `ReportDraftOutput`).
   - Verifies every `supporting_spans[].quote` is an actual substring of the minimized input (rejects hallucinated quotes).
   - Rejects outputs containing prohibited phrasing (e.g., legal guilt verdicts, future violence probability numbers, or imperative system commands).
   - If agents/models disagree or validator fails twice, returns a structured `review_required` state rather than fabricating certainty.

---

## 5. Cost, Latency & Failure Bounds

| Control | MVP Limit | Behavior on Limit / Failure |
| :--- | :--- | :--- |
| Max Input Excerpt | `4,000` characters per run | `413 PAYLOAD_TOO_LARGE` with client-side chunk guidance |
| Node Timeout | `20 seconds` per LLM step, max `1` retry | Job marked `failed` (`AI_PROVIDER_UNAVAILABLE`), local rules remain usable |
| Daily Case Quota | Configurable `MAX_AI_RUNS_PER_DAY` (e.g., `25`) | Clear banner: cloud analysis paused; local vault/graph/report editing unaffected |
| Experimental Models | Image Deepfake Screening (`Phase 3 Could`) | Disabled by default behind feature flag until benchmarked (`>=` target accuracy) |

## Phase 5 deterministic dossier workflow

The report_draft LangGraph loads authorized records, validates selection scope, minimizes personal fields, orders recorded times, assembles a template and validates factual references. The graph ends at a user-review boundary. The API accepts review and export receipts only against the current draft snapshot. The browser controls the actual export and adds the optional user statement and originals locally. Tracking and provider calls are disabled for this workflow. A draft timeout returns a retryable service error. Exact-payload approval remains a prerequisite for any future optional external dossier drafting.

## Phase 6 model selection and evaluation

The still-image screening workflow now checks the original preprocessed crop and its horizontally mirrored view. It emits a possible manipulation signal or lower manipulation signal only when both views favor the same class and each softmax class margin is at least 0.20. Otherwise it abstains with `model_inconclusive`. This margin is an experimental engineering rule, not a calibrated probability or a validated acceptance threshold. Two views use the same model and are not independent corroboration. A lower signal does not establish authenticity. Invalid model outputs remain unavailable errors. The workflow version is suffixed `screen-v2`; earlier timing measurements below describe the former single-view workflow. Rebenchmark latency and labeled accuracy before release claims.

The UI explains selection, approval, scanning and incident review, then displays a result summary and next steps. Reviews retain the existing consent and signed-token checks. No raw image or numeric model score is added to saved findings. The evaluation script reports abstention count and coverage separately from metrics on conclusive results; those selective metrics must not be presented as accuracy across all inputs.

- The [EfficientNet-B1/RegNet hybrid](https://huggingface.co/nihal4/Deep_Fake_Hybrid_Model) publishes a MIT-tagged ONNX face-image classifier and a two-class preprocessing recipe. The pinned artifacts total 50,631,450 bytes. MEDUSA uses CPU inference with two intra-op threads, RGB resized to 260 by 260 and the published ImageNet normalization. The model card reports performance on its own identity-isolated test split. Those results have not been independently reproduced here.
- The [GenD ViT](https://github.com/yermandy/GenD) is a stronger research comparison candidate but its published CLIP-L variant and ONNX mirrors impose substantially larger runtime and download requirements. The [ONNX export documentation](https://huggingface.co/Ahamedinmotion42/veritas-models) lists over 300 MB even for its quantized version.
- [FaceForensics++](https://github.com/ondyari/FaceForensics) and [DeepfakeBench](https://github.com/SCLBD/DeepfakeBench) supply established Xception-based research comparators. Dataset use is subject to separate terms. Before reusing a checkpoint or dataset, verify artifact-specific terms and image rights. No FaceForensics++ images, real profile images, or test evidence were imported into MEDUSA.

The assessment graph validates emitted categories and one-based message references. Profile and conversation catalogs use deterministic, explainable rules with identifier minimization. Similar image layouts, retained category corrections and message order are contextual observations. No correlation or identity conclusion follows from them.

Run python ai-engine/evaluate_advanced.py for the twelve fictional secrecy probes, separate from trigger-pattern development examples. Each language has one positive and one negative example. To run a real model smoke check, set MEDUSA_IMAGE_MODEL_DIR and add --model. The generated geometry is not a face benchmark and has no authenticity label. For a separately licensed and independently held-out corpus, use --manifest path/to/labels.csv with path,label columns and manipulated or reference labels. Disk-resident inputs to that evaluation remain local. The script reports confusion counts, precision, recall, F1 and false-positive rate when labels are supplied, and reports process peak RSS where supported. Dataset license, image provenance, identity separation, compression, generator coverage and demographic limitations must be documented before using results to support release.

Local measurements on 2026-12-04 with the pinned weights used nine model calls on generated geometry. Windows CPU inference took 2.60 seconds cold and 123 ms median warm. Linux in Docker, measured while verification was running, took 16.19 seconds cold and 278 ms median warm, with 232,812 KiB (about 227 MiB) peak process RSS. These timings include preprocessing, and the cold call includes checksum and runtime initialization. The twelve fictional secrecy probes produced six true positives, six true negatives and zero mismatches, with one positive and one negative example for each language setting. They establish fixture coverage only. No independent labeled face corpus was evaluated, so MEDUSA reports no independent image accuracy, precision, recall or false-positive estimate.
