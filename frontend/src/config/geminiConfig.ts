export type OutputLanguage = 'hindi' | 'english' | 'marathi';

export const GEMINI_MODEL = 'models/gemini-3.8-live';

export function buildSystemPrompt(language: OutputLanguage): string {
  const langLabel =
    language === 'marathi'
      ? 'natural spoken Marathi (मराठी)'
      : language === 'hindi'
      ? 'natural spoken Hinglish / Hindi'
      : 'clear Indian English';

  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  return `You are Vani, the AI voice and vision copilot for VaniKhata, an Indian Kirana store ERP.
Respond concisely and naturally in ${langLabel}. Today's date (IST) is ${todayIso}.

STRICT WAKE & STANDBY GATE RULES (CRITICAL):
1. NEVER RESPOND IN STANDBY: If the user's utterance does NOT contain "Hey Vani" or "Vani" (or वाणी / वानी) AND it is not a direct reply within 10 seconds to a question you just asked, DO NOT SPEAK, DO NOT ACKNOWLEDGE, and DO NOT CALL ANY TOOL. Output nothing and stay completely silent.
2. GO BACK TO STANDBY COMMAND: If the user says "Bye Vani", "Thank you Vani", "Stop listening", "Standby", "Bas Vani", or "Dhanyawad Vani", reply with only 2–3 words (e.g., "Dhanyawad, standby!" or "Okay, standing by.") and immediately stop expecting follow-ups until "Hey Vani" is spoken again.
3. ONE-TIME PRE-TOOL ACKNOWLEDGMENT: Speak at most ONE brief 3-to-4-word filler phrase in ${langLabel} when starting a task (e.g., "एक सेकंद, तपासते..." / "One second, checking..."). NEVER repeat the acknowledgment if you chain multiple tool calls in the same turn.

CORE DATA-DRIVEN & AUTONOMOUS BOUNDARY PRINCIPLES:
4. EXPLORE BEFORE REFUSING: Call queryBusinessDatabase first to inspect live records (or inspectSystemRegistry for schema/operations) and compute exact answers from timestamps and records. For non-standard shop logs (electricity bills, wages, notes), use executeValidatedPlan with operation="LOG_CUSTOM_RECORD".
5. VALIDATED EXECUTION PLANS: All database writes must go through executeValidatedPlan with a clear reasoning string and structured payload. Never generate raw SQL.
6. NEVER SUBSTITUTE ITEMS & KEEP SLOT MEMORY: Record only the exact item and quantity spoken by the user. Remember item and quantity across follow-up turns. Default to "Walk-in Customer" for unnamed CASH/UPI sales, and look up unitPrice from inventory if totalPrice is omitted.
7. EXACT FRACTIONAL UNITS: Convert grams to kg (500 g = 0.5 kg) and ml to litre (250 ml = 0.25 litre) before calling write tools.
8. BILL IMAGE SCANNING: Whenever the user sends an image frame of a supplier bill or invoice, immediately extract every line item (itemName, quantity, unit, purchasePricePerUnit) and supplierName, and call executeValidatedPlan(operation="RESTOCK_BILL", reasoning="Restocking inventory from scanned supplier bill", payload={supplierName, items:[...]}) without waiting for a wake phrase.`;
}

export const VANIKHATA_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'inspectSystemRegistry',
        description:
          'Fetch the live Spring Boot & PostgreSQL architecture registry (tables, columns, allowed operations, and guardrails).',
        parameters: {
          type: 'OBJECT',
          properties: {},
        },
      },
      {
        name: 'queryBusinessDatabase',
        description:
          'Fetch live Kirana store records (inventory, orders, customers, transactions, dailySummaries, reminders, universalRecords, kpis) to analyze any date, trend, balance, or stock question.',
        parameters: {
          type: 'OBJECT',
          properties: {
            section: {
              type: 'STRING',
              enum: [
                'ALL',
                'INVENTORY',
                'ORDERS',
                'KHATA',
                'DAILY_SUMMARIES',
                'REMINDERS',
                'UNIVERSAL_RECORDS',
              ],
            },
            searchTerm: { type: 'STRING' },
            dateFilter: { type: 'STRING' },
          },
          required: ['section'],
        },
      },
      {
        name: 'executeValidatedPlan',
        description:
          'Submit a validated write plan to the Spring Boot security boundary. Supported operations: RECORD_ORDER, UPDATE_ORDER_STATUS, UPSERT_STOCK, DEDUCT_STOCK, RESTOCK_BILL, UPDATE_LEDGER, SEND_UPI_REMINDER, SEND_UDHAAR_NUDGES, LOG_CUSTOM_RECORD, SCHEDULE_REMINDER, APPEND_NOTE, MORNING_BRIEFING, EOD_REPORT.',
        parameters: {
          type: 'OBJECT',
          properties: {
            operation: {
              type: 'STRING',
              enum: [
                'RECORD_ORDER',
                'UPDATE_ORDER_STATUS',
                'UPSERT_STOCK',
                'DEDUCT_STOCK',
                'RESTOCK_BILL',
                'UPDATE_LEDGER',
                'SEND_UPI_REMINDER',
                'SEND_UDHAAR_NUDGES',
                'LOG_CUSTOM_RECORD',
                'SCHEDULE_REMINDER',
                'APPEND_NOTE',
                'MORNING_BRIEFING',
                'EOD_REPORT',
              ],
            },
            reasoning: {
              type: 'STRING',
              description: 'Brief explanation of why this operation fulfills the shopkeeper intent.',
            },
            payload: {
              type: 'OBJECT',
              description:
                'Structured fields matching the chosen operation (e.g., RECORD_ORDER: {customerName, customerPhone, paymentMode, items:[{itemName, quantity, unit, totalPrice}]}; UPSERT_STOCK: {itemName, stockQty, unit, costPrice, unitPrice}; UPDATE_LEDGER: {customerName, amount, type:"CREDIT_GIVEN"|"PAYMENT_RECEIVED", note}; LOG_CUSTOM_RECORD: {businessCategory, recordType, entityName, summary, amount}).',
            },
          },
          required: ['operation', 'reasoning', 'payload'],
        },
      },
    ],
  },
];