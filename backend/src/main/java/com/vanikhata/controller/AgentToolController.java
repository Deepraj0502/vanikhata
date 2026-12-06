package com.vanikhata.controller;

import com.vanikhata.service.AgentPlanExecutionService;
import com.vanikhata.service.VaniKhataService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
@CrossOrigin(origins = "*")
public class AgentToolController {

    private final VaniKhataService service;
    private final AgentPlanExecutionService planExecutionService;

    public AgentToolController(
            VaniKhataService service,
            AgentPlanExecutionService planExecutionService) {
        this.service = service;
        this.planExecutionService = planExecutionService;
    }

    // ==================== AUTONOMOUS AGENT REGISTRY & VALIDATED BOUNDARY ====================

    @GetMapping("/agent/registry")
    public ResponseEntity getArchitectureRegistry() {
        return ResponseEntity.ok(Map.of(
                "database", "PostgreSQL (vanikhata)",
                "entities", Map.of(
                        "InventoryItem", Map.of(
                                "table", "inventory_item",
                                "columns", List.of("id", "itemName", "stockQty", "unit", "costPrice", "unitPrice", "lowStockThreshold"),
                                "allowedActions", List.of("READ", "UPSERT_STOCK", "DEDUCT_STOCK", "RESTOCK_BILL")
                        ),
                        "Customer", Map.of(
                                "table", "customer",
                                "columns", List.of("id", "name", "phone", "udhaarBalance", "updatedAt"),
                                "allowedActions", List.of("READ", "UPDATE_LEDGER", "SEND_UPI_REMINDER")
                        ),
                        "ShopOrder", Map.of(
                                "table", "shop_order",
                                "columns", List.of("id", "customer", "itemSummary", "totalAmount", "advancePaid", "balanceDue", "costOfGoodsSold", "profit", "paymentMode", "status", "createdAt"),
                                "allowedActions", List.of("READ", "RECORD_ORDER", "UPDATE_STATUS")
                        ),
                        "DailySummary", Map.of(
                                "table", "daily_summary",
                                "columns", List.of("id", "summaryDate", "totalSales", "netProfit", "conversationNotes", "eodDigest"),
                                "allowedActions", List.of("READ", "APPEND_NOTE")
                        ),
                        "UniversalRecord", Map.of(
                                "table", "universal_record",
                                "columns", List.of("id", "businessCategory", "recordType", "entityName", "summary", "amount", "dynamicAttributesJson"),
                                "allowedActions", List.of("READ", "LOG_CUSTOM_RECORD")
                        ),
                        "ScheduledReminder", Map.of(
                                "table", "scheduled_reminder",
                                "columns", List.of("id", "taskTitle", "remindAt", "targetPhone", "status"),
                                "allowedActions", List.of("READ", "SCHEDULE_REMINDER")
                        )
                ),
                "guardrails", List.of(
                        "Raw SQL DDL/DML (DROP, TRUNCATE, ALTER, DELETE_ALL) is strictly blocked.",
                        "stockQty and monetary amounts cannot be negative.",
                        "All mutations must map to a validated domain operation in VaniKhataService."
                )
        ));
    }

    @PostMapping("/agent/execute-plan")
    public ResponseEntity executeValidatedPlan(@RequestBody Map<String, Object> plan) {
        return ResponseEntity.ok(planExecutionService.validateAndExecute(plan));
    }

    // ==================== LEGACY / DIRECT TOOL DISPATCH ====================

    @PostMapping("/agent/tool-call")
    @SuppressWarnings("unchecked")
    public ResponseEntity executeTool(@RequestBody Map<String, Object> payload) {
        String toolName = (String) payload.get("name");
        Map<String, Object> args = payload.get("args") != null
                ? (Map<String, Object>) payload.get("args")
                : Map.of();

        Map<String, Object> result = switch (toolName) {
            case "getInventoryStatus" -> service.getInventoryStatus(args);
            case "upsertInventoryItem" -> service.upsertInventoryItem(args);
            case "recordCustomOrder" -> service.recordCustomOrder(args);
            case "updateUdhaarLedger" -> service.updateUdhaarLedger(args);
            case "deductInventory" -> service.deductInventory(args);
            case "getCustomerBalance" -> service.getCustomerBalance(args);
            case "logUniversalBusinessRecord" -> service.logUniversalBusinessRecord(args);
            case "scheduleWhatsAppReminder" -> service.scheduleReminder(args);
            case "restockInventoryFromBill" -> service.restockInventoryFromBill(args);
            case "sendUdhaarPaymentReminders" -> service.sendUdhaarPaymentReminders(args);
            case "triggerDailyWhatsAppReport" -> service.generateAndSendDailyReport(args);
            case "getProfitLossSummary" -> service.getProfitLossSummary(args);
            case "appendDailyContext" -> service.appendDailyContext(args);
            case "getHistoricalDaySummary" -> service.getHistoricalDaySummary(args);
            case "get_morning_briefing" -> {
                String ownerPhone = (String) args.get("targetOwnerPhone");
                boolean sendWhatsApp = Boolean.TRUE.equals(args.get("sendWhatsApp"));
                yield service.getMorningBriefing(ownerPhone, sendWhatsApp);
            }
            case "send_udhaar_upi_reminder" -> {
                String customerName = String.valueOf(args.getOrDefault("customerName", "")).trim();
                String ownerPhone = (String) args.get("targetOwnerPhone");
                yield service.sendUdhaarUpiReminder(customerName, ownerPhone);
            }
            default -> Map.of("status", "error", "message", "Unknown tool: " + toolName);
        };

        return ResponseEntity.ok(result);
    }

    // ==================== DASHBOARD & DIRECT UI CRUD ENDPOINTS ====================

    @PostMapping("/summaries/note")
    public ResponseEntity addManualSummaryNote(@RequestBody Map<String, Object> body) {
        return ResponseEntity.ok(service.appendDailyContext(body));
    }

    @GetMapping("/dashboard")
    public ResponseEntity getDashboardData() {
        return ResponseEntity.ok(service.getDashboardSnapshot());
    }

    @GetMapping("/inventory")
    public ResponseEntity listInventory(
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "false") boolean lowStockOnly) {
        return ResponseEntity.ok(service.getInventoryStatus(Map.of(
                "itemName", q != null ? q : "",
                "onlyLowStock", lowStockOnly
        )));
    }

    @PostMapping("/inventory")
    public ResponseEntity saveInventory(@RequestBody Map<String, Object> body) {
        return ResponseEntity.ok(service.upsertInventoryItem(body));
    }

    @DeleteMapping("/inventory/{id}")
    public ResponseEntity deleteInventory(@PathVariable Long id) {
        return ResponseEntity.ok(service.deleteInventoryItem(id));
    }

    @PostMapping("/orders")
    public ResponseEntity createOrder(@RequestBody Map<String, Object> body) {
        return ResponseEntity.ok(service.recordCustomOrder(body));
    }

    @PatchMapping("/orders/{id}/status")
    public ResponseEntity patchOrderStatus(
            @PathVariable Long id,
            @RequestBody Map<String, String> body) {
        return ResponseEntity.ok(service.updateOrderStatus(
                id,
                body.getOrDefault("status", "DELIVERED"),
                body.get("targetOwnerPhone")
        ));
    }

    @DeleteMapping("/orders/{id}")
    public ResponseEntity deleteOrder(@PathVariable Long id) {
        return ResponseEntity.ok(service.deleteOrder(id));
    }

    @PostMapping("/ledger")
    public ResponseEntity postLedger(@RequestBody Map<String, Object> body) {
        return ResponseEntity.ok(service.updateUdhaarLedger(body));
    }

    @DeleteMapping("/reminders/{id}")
    public ResponseEntity deleteReminder(@PathVariable Long id) {
        return ResponseEntity.ok(service.deleteReminder(id));
    }

    @DeleteMapping("/universal/{id}")
    public ResponseEntity deleteUniversal(@PathVariable Long id) {
        return ResponseEntity.ok(service.deleteUniversalRecord(id));
    }
}