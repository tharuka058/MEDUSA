# MEDUSA — Intelligent Digital Protection for Women

**MEDUSA** is an AI-powered digital safety, threat intelligence, and abuse analysis platform designed to protect women from online harassment, cyberstalking, doxxing, impersonation, and coordinated digital abuse.

Developed by **Team Code Hunters** (University of Peradeniya) for the **NEXT HER 2026 Buildathon**.

---

## Overview

Women and marginalized individuals face escalating risks of technology-facilitated gender-based violence (TFGBV), including non-consensual content sharing, coordinated harassment campaigns, impersonation, and threatening messages across social platforms.

**MEDUSA** empowers survivors and at-risk users with proactive threat detection, multi-agent abuse analysis, visual network/incident mapping, and privacy-preserving evidence documentation—delivered through an accessible, installable Progressive Web App (PWA).

---

## Planned Features

- **Multi-Agent Digital Abuse Analysis**
  - Automated classification of harassment, cyberstalking, hate speech, blackmail, and impersonation using LangGraph-orchestrated AI agents.
  - Severity scoring, escalation detection, and contextual risk assessment.
- **Interactive Threat & Relationship Mapping**
  - Visual incident timelines, perpetrator/account link graphs, and escalation flow diagrams powered by **React Flow**.
- **Privacy-First Evidence Vault**
  - Tamper-aware evidence ingestion, metadata preservation, and structured incident reports ready for legal or platform reporting.
- **Safe & Accessible PWA Experience**
  - Installable mobile-first Progressive Web App with quick-exit safety patterns, offline readiness, and low-friction reporting workflows.
- **Actionable Safety Guidance & Support Pathways**
  - Tailored mitigation steps, platform takedown guidance, and local/institutional support resource routing.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Next.js, TypeScript, Tailwind CSS, React Flow, PWA |
| **Backend** | FastAPI, Python, REST APIs |
| **AI Engine** | LangGraph, AI Agents, Digital Abuse Analysis Pipelines |
| **Database** | Supabase PostgreSQL, Row-Level Security (RLS), SQL Migrations |
| **Testing** | Functional, Integration, and Security Testing Suites |

---

## Repository Structure

```text
MEDUSA/
├── frontend/       # Next.js, TypeScript, Tailwind CSS, React Flow, and PWA
├── backend/        # FastAPI, Python, and REST APIs
├── ai-engine/      # LangGraph, AI agents, and digital abuse analysis
├── database/       # Supabase PostgreSQL schemas, migrations, policies, and seeds
├── docs/           # Project documentation, API specs, security, and architecture
├── design/         # UI/UX designs, wireframes, logos, branding, and assets
├── tests/          # Functional, integration, and security testing
├── .env.example    # Environment variable placeholders
├── .gitignore      # Git exclusion rules
└── README.md       # Project overview
```

---

## Getting Started (Configuration)

1. Copy `.env.example` to `.env` (and service-specific `.env.local` files as needed) once development modules are initialized.
2. Fill in the required environment placeholders locally. **Never commit `.env` files, API keys, or sensitive evidence data.**

---

## Team — Code Hunters

**University of Peradeniya**  
Built for **NEXT HER 2026 Buildathon**
