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
| **Frontend** | Vite, React 19, TypeScript, Tailwind CSS |
| **Backend** | FastAPI, Python, REST APIs |
| **AI Engine** | LangGraph, AI Agents, Digital Abuse Analysis Pipelines |
| **Database** | PostgreSQL 16, SQLAlchemy 2.0, Alembic, row-level security (RLS) |
| **Testing** | Functional, Integration, and Security Testing Suites |

---

## Repository Structure

```text
MEDUSA/
├── frontend/       # Vite, React 19, TypeScript, and Tailwind CSS
├── backend/        # FastAPI, Python, and REST APIs
├── ai-engine/      # LangGraph, AI agents, and digital abuse analysis
├── database/       # PostgreSQL migrations, policies, and fictional seeds
├── docs/           # Project documentation, API specs, security, and architecture
├── design/         # UI/UX designs, wireframes, logos, branding, and assets
├── tests/          # Functional, integration, and security testing
├── .env.example    # Environment variable placeholders
├── .gitignore      # Git exclusion rules
└── README.md       # Project overview
```

---

## Phase 0 setup

The frontend is a demo. The backend currently exposes database readiness, while the database contains the Phase 0 schema and ownership policies.

Copy `.env.example` to `.env` if needed and set separate PostgreSQL passwords. Keep `.env`, keys, and evidence out of Git.

```powershell
docker compose up -d --build --wait backend
docker compose run --rm migrate python /app/database/seeds/seed_demo.py
docker compose up -d frontend
```

See the [deployment plan](docs/deployment-plan.md) for database ports, migrations, and tests.

---

## Team — Code Hunters

**University of Peradeniya**  
Built for **NEXT HER 2026 Buildathon**
