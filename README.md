# 🎙️ VaniKhata — Autonomous Multilingual Voice & Vision AI ERP for Indian SMBs

**VaniKhata** is a hands-free, multilingual (**Hindi, Marathi, and Indian English**) AI operations copilot powered by **Gemini 3.8 Live**, **React + Vite**, **Spring Boot**, and **PostgreSQL**.

Built for India's 60M+ micro and small businesses—including Kirana & retail stores, pharmacies, hardware shops, cloud kitchens, and service merchants—VaniKhata turns natural spoken voice commands and phone camera bill snapshots into validated database operations: order billing, fractional inventory tracking, real-time COGS profit analytics, *udhaar* (credit) ledgers, custom business logs, and automated WhatsApp receipts and UPI payment reminders.

---

## ✨ Key Innovations

1. **Counter-Grade Audio Pipeline (`AudioWorklet` + 300ms Pre-Roll Ring Buffer):**
   * Filters ambient shop chatter with adaptive RMS noise gating (`Crowd` / `Normal` / `Quiet` modes).
   * Uses a **300ms circular pre-roll buffer** so the initial attack of `"Hey Vani"` is never clipped when waking from Standby, paired with explicit voice sleep triggers (`"Thank you Vani"` / `"Bye Vani"`).
2. **Schema-Aware ReAct Agent (`inspectSystemRegistry`):**
   * Instead of brittle hardcoded intents, Gemini inspects the live Spring Boot metadata registry (`/api/agent/registry`) to reason across historical daily summaries, inventory, customer *khata*, and a domain-adaptive `UniversalRecord` schema.
3. **Deterministic Security & Validation Boundary (`executeValidatedPlan`):**
   * Zero raw SQL generation. Every AI-proposed write passes through `AgentPlanExecutionService` in Spring Boot—enforcing domain invariants, fractional unit normalization (`g → kg`, `ml → litre`), COGS margin calculation, and negative-stock prevention.
4. **Snap-to-Stock Vision Scanner:**
   * Captures supplier bills over WebSockets (`realtimeInput.video`) using Gemini Vision to extract line items, quantities, units, and purchase rates for batch inventory restocking.
5. **Automated WhatsApp & UPI Recovery:**
   * Dispatches instant order receipts, Morning Briefings, EOD profit digests, and *udhaar* reminders with embedded UPI deep links and QR codes.

---

## 🏗️ System Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                    FRONTEND (React 19 + TypeScript + Vite)              │
│  • NearFieldPcmProcessor (AudioWorklet + 300ms Pre-Roll Noise Gate)     │
│  • Camera Bill Scanner (JPEG Frame Capture) & Live Tool Console         │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ Bidirectional WebSocket (16kHz PCM + Video)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                       GEMINI 3.8 LIVE MULTIMODAL ENGINE                 │
│  • Real-time Hindi / Marathi / Indian English Speech-to-Speech          │
│  • Invoice Vision Extraction & Multi-Step ReAct Tool Orchestration      │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ Structured Function Calls
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                 BACKEND SECURITY BOUNDARY (Spring Boot)                 │
│  • GET  /api/agent/registry      -> Live Schema & Operation Guardrails  │
│  • POST /api/agent/execute-plan  -> Validated Domain Mutation Engine    │
│  • Unit Normalization (g->kg, ml->L) • COGS Profit • WhatsApp Triggers  │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ JPA / ACID Transactions
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                        PERSISTENCE (PostgreSQL)                         │
│  Inventory • Orders • Customers & Udhaar Ledger • Daily Summaries •     │
│  Reminders • UniversalRecords (Custom Business Logs)                    │
└─────────────────────────────────────────────────────────────────────────┘