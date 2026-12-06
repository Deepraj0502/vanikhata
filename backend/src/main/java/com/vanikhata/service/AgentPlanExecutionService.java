package com.vanikhata.service;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.Map;
import java.util.Set;

@Slf4j
@Service
@RequiredArgsConstructor
public class AgentPlanExecutionService {

    private final VaniKhataService vaniKhataService;

    private static final Set<String> ALLOWED_OPERATIONS = Set.of(
        "RECORD_ORDER",
        "UPDATE_ORDER_STATUS",
        "UPSERT_STOCK",
        "DEDUCT_STOCK",
        "RESTOCK_BILL",
        "UPDATE_LEDGER",
        "SEND_UPI_REMINDER",
        "SEND_UDHAAR_NUDGES",
        "LOG_CUSTOM_RECORD",
        "SCHEDULE_REMINDER",
        "APPEND_NOTE",
        "MORNING_BRIEFING",
        "EOD_REPORT"
    );

    @SuppressWarnings("unchecked")
    public Map<String, Object> validateAndExecute(Map<String, Object> plan) {
        if (plan == null || plan.isEmpty()) {
            return Map.of("status", "error", "message", "Empty execution plan.");
        }

        String operation = String.valueOf(plan.getOrDefault("operation", "")).trim().toUpperCase();
        String reasoning = String.valueOf(plan.getOrDefault("reasoning", ""));
        Map<String, Object> payload = plan.get("payload") instanceof Map
                ? (Map<String, Object>) plan.get("payload")
                : Map.of();

        if (operation.contains("SQL") || operation.contains("DROP") || operation.contains("ALTER")) {
            log.warn("Blocked unsafe SQL/DDL attempt from agent: {}", plan);
            return Map.of("status", "rejected", "reason", "Direct SQL or schema modification is forbidden.");
        }

        if (!ALLOWED_OPERATIONS.contains(operation)) {
            return Map.of(
                "status", "rejected",
                "reason", "Unsupported operation '" + operation + "'. Allowed: " + ALLOWED_OPERATIONS
            );
        }

        if (payload.get("stockQty") != null && toDec(payload.get("stockQty")).signum() < 0) {
            return Map.of("status", "rejected", "reason", "Validation failed: stockQty cannot be negative.");
        }
        if (payload.get("amount") != null && toDec(payload.get("amount")).signum() <= 0) {
            return Map.of("status", "rejected", "reason", "Validation failed: ledger amount must be positive.");
        }

        log.info("Executing validated agent plan [{}] — Reason: {}", operation, reasoning);

        String ownerPhone = payload.get("targetOwnerPhone") != null
                ? String.valueOf(payload.get("targetOwnerPhone"))
                : null;

        return switch (operation) {
            case "RECORD_ORDER" -> vaniKhataService.recordCustomOrder(payload);
            case "UPDATE_ORDER_STATUS" -> vaniKhataService.updateOrderStatus(
                    Long.parseLong(String.valueOf(payload.get("orderId"))),
                    String.valueOf(payload.get("status")),
                    ownerPhone
            );
            case "UPSERT_STOCK" -> vaniKhataService.upsertInventoryItem(payload);
            case "DEDUCT_STOCK" -> vaniKhataService.deductInventory(payload);
            case "RESTOCK_BILL" -> vaniKhataService.restockInventoryFromBill(payload);
            case "UPDATE_LEDGER" -> vaniKhataService.updateUdhaarLedger(payload);
            case "SEND_UPI_REMINDER" -> vaniKhataService.sendUdhaarUpiReminder(
                    String.valueOf(payload.get("customerName")),
                    ownerPhone
            );
            case "SEND_UDHAAR_NUDGES" -> vaniKhataService.sendUdhaarPaymentReminders(payload);
            case "LOG_CUSTOM_RECORD" -> vaniKhataService.logUniversalBusinessRecord(payload);
            case "SCHEDULE_REMINDER" -> vaniKhataService.scheduleReminder(payload);
            case "APPEND_NOTE" -> vaniKhataService.appendDailyContext(payload);
            case "MORNING_BRIEFING" -> vaniKhataService.getMorningBriefing(
                    ownerPhone,
                    Boolean.parseBoolean(String.valueOf(payload.getOrDefault("sendWhatsApp", true)))
            );
            case "EOD_REPORT" -> vaniKhataService.generateAndSendDailyReport(payload);
            default -> Map.of("status", "error", "message", "Unhandled operation: " + operation);
        };
    }

    private BigDecimal toDec(Object val) {
        try {
            return new BigDecimal(String.valueOf(val).trim());
        } catch (Exception e) {
            return BigDecimal.ZERO;
        }
    }
}