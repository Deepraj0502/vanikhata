package com.vanikhata.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.vanikhata.entity.*;
import com.vanikhata.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class VaniKhataService {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final BigDecimal THOUSAND = BigDecimal.valueOf(1000);
    private static final BigDecimal DOZEN = BigDecimal.valueOf(12);
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final CustomerRepo customerRepo;
    private final InventoryRepo inventoryRepo;
    private final OrderRepo orderRepo;
    private final LedgerRepo ledgerRepo;
    private final UniversalRecordRepo universalRecordRepo;
    private final ReminderRepo reminderRepo;
    private final WhatsAppService whatsAppService;
    private final DailySummaryRepo dailySummaryRepo;

    @Value("${whatsapp.owner-phone}")
    private String ownerPhone;

    /** Result of processing one order line: its price, cost, display text and optional low-stock alert. */
    private record LineResult(BigDecimal total, BigDecimal cost, String description, String alert) {}

    // ==================== HELPERS ====================

    private static LocalDate today() {
        return LocalDate.now(IST);
    }

    private static LocalDateTime now() {
        return LocalDateTime.now(IST);
    }

    /** Trimmed string arg; blank or the literal "null" falls back to def. Null-safe on the map. */
    private static String str(Map<String, Object> a, String k, String def) {
        if (a == null || a.get(k) == null) return def;
        String val = String.valueOf(a.get(k)).trim();
        return (val.isEmpty() || "null".equalsIgnoreCase(val)) ? def : val;
    }

    /** Numeric arg; missing, blank, "null", "NaN" or unparsable values fall back to def. Null-safe on the map. */
    private static BigDecimal dec(Map<String, Object> a, String k, BigDecimal def) {
        if (a == null || a.get(k) == null) return def;
        String s = String.valueOf(a.get(k)).trim();
        if (s.isEmpty() || "null".equalsIgnoreCase(s) || "NaN".equalsIgnoreCase(s)) return def;
        try {
            return new BigDecimal(s);
        } catch (NumberFormatException e) {
            return def;
        }
    }

    private static String plain(BigDecimal n) {
        return n.stripTrailingZeros().toPlainString();
    }

    private static String qtyLabel(BigDecimal qty, String unit) {
        return plain(qty) + (unit == null || unit.isEmpty() ? "" : " " + unit);
    }

    private static <T> BigDecimal sum(Collection<T> xs, Function<T, BigDecimal> f) {
        return xs.stream().map(f).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    private static BigDecimal revenue(List<ShopOrder> orders) {
        return sum(orders, ShopOrder::getTotalAmount);
    }

    private static BigDecimal cogs(List<ShopOrder> orders) {
        return sum(orders, o -> o.getCostOfGoodsSold() != null ? o.getCostOfGoodsSold() : BigDecimal.ZERO);
    }

    private static Map<String, Object> deleted(Long id) {
        return Map.of("status", "success", "deletedId", id);
    }

    private static String bullets(Collection<String> lines, String emptyText) {
        return lines.isEmpty()
                ? "• " + emptyText
                : lines.stream().map(l -> "• " + l).collect(Collectors.joining("\n"));
    }

    private static List<String> stockLabels(List<InventoryItem> items) {
        return items.stream()
                .map(i -> i.getItemName() + " (" + qtyLabel(i.getStockQty(), i.getUnit()) + " left)")
                .toList();
    }

    private static String debtorLine(Customer c) {
        return c.getName() + ": ₹" + c.getUdhaarBalance();
    }

    /** Strips non-digits from a raw phone; falls back to the owner's number when nothing usable is left. */
    private String phoneOrOwner(String raw) {
        String digits = raw == null ? "" : raw.replaceAll("[^0-9]", "");
        return digits.isBlank() ? ownerPhone : digits;
    }

    private String resolvePhone(Map<String, Object> args) {
        return phoneOrOwner(str(args, "targetOwnerPhone", null));
    }

    /** Finds a customer by name, or creates one. An existing customer's phone is never overwritten. */
    private Customer findOrCreateCustomer(String name, String phoneForNewCustomer) {
        return customerRepo.findFirstByNameContainingIgnoreCase(name.trim())
                .orElseGet(() -> customerRepo.save(Customer.builder()
                        .name(name.trim())
                        .phone(phoneForNewCustomer)
                        .udhaarBalance(BigDecimal.ZERO)
                        .build()));
    }

    /** Applies a ledger entry to the customer's udhaar balance and records the transaction. */
    private void postLedger(Customer c, String txnType, BigDecimal amount, String note) {
        BigDecimal bal = c.getUdhaarBalance();
        boolean isPayment = "PAYMENT_RECEIVED".equalsIgnoreCase(txnType);
        c.setUdhaarBalance(isPayment
                ? bal.subtract(amount).max(BigDecimal.ZERO)
                : bal.add(amount));
        c.setUpdatedAt(now());
        customerRepo.save(c);

        ledgerRepo.save(LedgerTxn.builder()
                .customer(c)
                .txnType(isPayment ? "PAYMENT_RECEIVED" : "CREDIT_ADDED")
                .amount(amount)
                .note(note)
                .build());
    }

    private boolean isLow(InventoryItem i) {
        return i.getStockQty().compareTo(i.getLowStockThreshold()) <= 0;
    }

    private List<InventoryItem> lowStockItems() {
        return inventoryRepo.findAll().stream().filter(this::isLow).toList();
    }

    private String lowStockWarning(InventoryItem i) {
        return "LOW STOCK WARNING: " + i.getItemName() + " only " + plain(i.getStockQty()) + " " + i.getUnit() + " left!";
    }

    /** Exact-ish match first; for multi-word names, falls back to the first word. */
    private Optional<InventoryItem> findInventoryLoose(String name) {
        Optional<InventoryItem> match = inventoryRepo.findFirstByItemNameContainingIgnoreCase(name);
        if (match.isPresent() || !name.contains(" ")) return match;
        return inventoryRepo.findFirstByItemNameContainingIgnoreCase(name.split(" ")[0]);
    }

    private List<ShopOrder> todaysOrders() {
        LocalDate d = today();
        return orderRepo.findByCreatedAtBetweenOrderByCreatedAtDesc(d.atStartOfDay(), d.atTime(LocalTime.MAX));
    }

    private DailySummary summaryFor(LocalDate date) {
        return dailySummaryRepo.findBySummaryDate(date)
                .orElseGet(() -> DailySummary.builder().summaryDate(date).conversationNotes("").build());
    }

    /** Shorthand for appending a line to today's conversation notes. */
    private void logNote(String text) {
        appendDailyContext(Map.of("note", text));
    }

    private static String normUnit(String u) {
        String s = u.trim().toLowerCase();
        return (s.equals("litre") || s.equals("liter") || s.equals("litres")) ? "l" : s;
    }

    /** Converts a sold quantity in saleUnit (e.g. 500 g) into the stock unit (e.g. 0.500 kg). */
    private BigDecimal convertToStockUnit(BigDecimal qty, String saleUnit, String stockUnit) {
        if (saleUnit == null || stockUnit == null) return qty;
        String s = normUnit(saleUnit);
        String t = normUnit(stockUnit);
        if (s.equals(t)) return qty;

        if ((s.equals("g") && t.equals("kg")) || (s.equals("ml") && t.equals("l")))
            return qty.divide(THOUSAND, 3, RoundingMode.HALF_UP);
        if ((s.equals("kg") && t.equals("g")) || (s.equals("l") && t.equals("ml")))
            return qty.multiply(THOUSAND);
        if (s.equals("pcs") && t.equals("dozen")) return qty.divide(DOZEN, 3, RoundingMode.HALF_UP);
        if (s.equals("dozen") && t.equals("pcs")) return qty.multiply(DOZEN);
        return qty;
    }

    // ==================== 1. INVENTORY & STOCK ====================

    public Map<String, Object> getInventoryStatus(Map<String, Object> args) {
        String query = str(args, "itemName", "");
        boolean onlyLowStock = Boolean.parseBoolean(str(args, "onlyLowStock", "false"));

        List<InventoryItem> items = query.isEmpty()
                ? inventoryRepo.findAllByOrderByItemNameAsc()
                : inventoryRepo.findByItemNameContainingIgnoreCase(query);

        List<Map<String, Object>> summaryList = items.stream()
                .filter(i -> !onlyLowStock || isLow(i))
                .map(i -> Map.<String, Object>of(
                        "id", i.getId(),
                        "itemName", i.getItemName(),
                        "stockQty", i.getStockQty(),
                        "unit", i.getUnit(),
                        "costPrice", i.getCostPrice(),
                        "unitPrice", i.getUnitPrice(),
                        "lowStockThreshold", i.getLowStockThreshold(),
                        "isLowStock", isLow(i)))
                .toList();

        return Map.of("status", "success", "count", summaryList.size(), "items", summaryList);
    }

    @Transactional
    public Map<String, Object> upsertInventoryItem(Map<String, Object> args) {
        BigDecimal idValue = dec(args, "id", null);
        Long id = idValue != null ? idValue.longValue() : null;
        String itemName = str(args, "itemName", "Unnamed Item");

        Optional<InventoryItem> existing = id != null
                ? inventoryRepo.findById(id)
                : inventoryRepo.findFirstByItemNameContainingIgnoreCase(itemName);
        InventoryItem item = existing.orElseGet(InventoryItem::new);

        item.setItemName(itemName);
        item.setUnit(str(args, "unit", "pcs").toLowerCase());
        item.setStockQty(dec(args, "stockQty", BigDecimal.ZERO).max(BigDecimal.ZERO));
        item.setLowStockThreshold(dec(args, "lowStockThreshold", BigDecimal.valueOf(5)).max(BigDecimal.ZERO));
        item.setCostPrice(dec(args, "costPrice", BigDecimal.ZERO).max(BigDecimal.ZERO));
        item.setUnitPrice(dec(args, "unitPrice", BigDecimal.ZERO).max(BigDecimal.ZERO));
        InventoryItem saved = inventoryRepo.save(item);

        logNote("Stock updated: " + saved.getItemName() + " = " + qtyLabel(saved.getStockQty(), saved.getUnit())
                + " (Cost ₹" + saved.getCostPrice() + ", Sell ₹" + saved.getUnitPrice() + ")");

        return Map.of("status", "success", "item", saved);
    }

    @Transactional
    public Map<String, Object> deleteInventoryItem(Long id) {
        inventoryRepo.deleteById(id);
        return deleted(id);
    }

    @Transactional
    public Map<String, Object> deductInventory(Map<String, Object> args) {
        String itemName = str(args, "itemName", null);
        if (itemName == null) {
            throw new RuntimeException("itemName is required");
        }
        BigDecimal qty = dec(args, "quantity", BigDecimal.ONE);

        InventoryItem item = inventoryRepo.findFirstByItemNameContainingIgnoreCase(itemName)
                .orElseThrow(() -> new RuntimeException("Item not found: " + itemName));
        item.setStockQty(item.getStockQty().subtract(qty).max(BigDecimal.ZERO));
        inventoryRepo.save(item);

        logNote("Deducted " + qtyLabel(qty, item.getUnit()) + " from " + item.getItemName()
                + " (Remaining: " + qtyLabel(item.getStockQty(), item.getUnit()) + ")");

        return Map.of(
                "status", "success",
                "item", item.getItemName(),
                "remainingStock", item.getStockQty(),
                "lowStock", isLow(item)
        );
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> restockInventoryFromBill(Map<String, Object> args) {
        Object rawItems = args.get("items");
        List<Map<String, Object>> items = new ArrayList<>();

        if (rawItems instanceof List<?> list) {
            for (Object obj : list) {
                if (obj instanceof Map<?, ?> m) {
                    items.add((Map<String, Object>) m);
                }
            }
        } else if (rawItems instanceof Map<?, ?> singleMap) {
            items.add((Map<String, Object>) singleMap);
        } else if (args.get("itemName") != null) {
            items.add(args);
        }

        if (items.isEmpty()) {
            return Map.of("status", "error", "message", "No items extracted from bill");
        }

        List<String> updatedSummaries = new ArrayList<>();
        for (Map<String, Object> entry : items) {
            String name = str(entry, "itemName", "Item").trim();
            BigDecimal addQty = dec(entry, "quantity", dec(entry, "stockQty", BigDecimal.ONE));
            String unit = str(entry, "unit", "pcs").toLowerCase().trim();

            // Normalize fractional units (g -> kg, ml -> litre)
            if ("g".equals(unit) || "gm".equals(unit) || "grams".equals(unit)) {
                addQty = addQty.divide(BigDecimal.valueOf(1000), 3, java.math.RoundingMode.HALF_UP);
                unit = "kg";
            } else if ("ml".equals(unit)) {
                addQty = addQty.divide(BigDecimal.valueOf(1000), 3, java.math.RoundingMode.HALF_UP);
                unit = "litre";
            }

            BigDecimal sellingPrice = dec(entry, "unitPrice", BigDecimal.ZERO);
            BigDecimal purchasePerUnit = dec(entry, "purchasePricePerUnit",
                    dec(entry, "rate", dec(entry, "price", BigDecimal.ZERO)));
            BigDecimal totalLinePrice = dec(entry, "totalPrice", dec(entry, "totalAmount", BigDecimal.ZERO));

            if (purchasePerUnit.signum() <= 0 && totalLinePrice.signum() > 0 && addQty.signum() > 0) {
                purchasePerUnit = totalLinePrice.divide(addQty, 2, java.math.RoundingMode.HALF_UP);
            }

            BigDecimal cost = dec(entry, "costPrice",
                    purchasePerUnit.signum() > 0 ? purchasePerUnit : sellingPrice);

            final String finalUnit = unit;
            final BigDecimal finalCost = cost;
            final BigDecimal finalSellingPrice = sellingPrice;

            InventoryItem item = inventoryRepo.findFirstByItemNameContainingIgnoreCase(name)
                    .orElseGet(() -> InventoryItem.builder()
                            .itemName(name)
                            .unit(finalUnit)
                            .stockQty(BigDecimal.ZERO)
                            .lowStockThreshold(BigDecimal.valueOf(5))
                            .costPrice(finalCost)
                            .unitPrice(finalSellingPrice.signum() > 0
                                    ? finalSellingPrice
                                    : finalCost.multiply(BigDecimal.valueOf(1.15)).setScale(2, java.math.RoundingMode.HALF_UP))
                            .build());

            item.setStockQty(item.getStockQty().add(addQty));
            if (finalCost.signum() > 0) item.setCostPrice(finalCost);
            if (finalSellingPrice.signum() > 0) item.setUnitPrice(finalSellingPrice);
            inventoryRepo.save(item);

            updatedSummaries.add(
                    item.getItemName() + " (+" + plain(addQty) + " → " + qtyLabel(item.getStockQty(), item.getUnit()) + ")"
            );
        }

        String supplier = str(args, "supplierName", "");
        String prefix = supplier.isBlank() ? "Restocked via bill scan: " : "Restocked (" + supplier + "): ";
        logNote(prefix + String.join(", ", updatedSummaries));

        return Map.of(
                "status", "success",
                "restockedCount", updatedSummaries.size(),
                "details", updatedSummaries
        );
    }

    // ==================== 2. ORDERS ====================

    /** Wraps the legacy flat order payload as a single order line. */
    private static Map<String, Object> legacyLine(Map<String, Object> args) {
        return Map.of(
                "itemName", str(args, "itemSummary", str(args, "itemName", "Order Item")),
                "quantity", dec(args, "quantity", BigDecimal.ONE),
                "unit", str(args, "unit", ""),
                "totalPrice", dec(args, "totalAmount", dec(args, "totalPrice", BigDecimal.ZERO))
        );
    }

    /**
     * Prices one order line, works out its cost of goods and deducts the stock.
     * If no line price is given, the inventory selling price is used.
     */
    private LineResult processOrderLine(String itemName, BigDecimal rawQty, String saleUnit, BigDecimal givenTotal) {
        BigDecimal lineTotal = givenTotal;
        BigDecimal cost = BigDecimal.ZERO;
        String alert = null;
        String displayUnit = saleUnit;

        Optional<InventoryItem> invOpt = findInventoryLoose(itemName);
        if (invOpt.isPresent()) {
            InventoryItem inv = invOpt.get();
            if (displayUnit.isEmpty()) displayUnit = inv.getUnit();

            BigDecimal qtyInStockUnit = convertToStockUnit(rawQty, displayUnit, inv.getUnit());
            if (lineTotal.signum() == 0 && inv.getUnitPrice().signum() > 0) {
                lineTotal = inv.getUnitPrice().multiply(qtyInStockUnit).setScale(2, RoundingMode.HALF_UP);
            }
            cost = inv.getCostPrice().multiply(qtyInStockUnit).setScale(2, RoundingMode.HALF_UP);

            inv.setStockQty(inv.getStockQty().subtract(qtyInStockUnit).max(BigDecimal.ZERO));
            inventoryRepo.save(inv);

            if (isLow(inv)) alert = lowStockWarning(inv);
        }

        return new LineResult(lineTotal, cost, itemName + " (" + qtyLabel(rawQty, displayUnit) + ")", alert);
    }

    @Transactional
    @SuppressWarnings("unchecked")
    public Map<String, Object> recordCustomOrder(Map<String, Object> args) {
        String activePhone = resolvePhone(args);
        String customerName = str(args, "customerName", "Walk-in Customer");
        String customerPhone = phoneOrOwner(str(args, "customerPhone", activePhone));
        String paymentMode = str(args, "paymentMode", "").toUpperCase();
        String customSpecs = str(args, "customSpecs", "Standard");
        boolean sendBill = Boolean.parseBoolean(str(args, "sendWhatsAppBill", "true"));

        Customer customer = findOrCreateCustomer(customerName, customerPhone);

        // One code path for both the multi-item payload and the legacy flat payload
        Object rawItems = args.get("items");
        List<Map<String, Object>> lines = (rawItems instanceof List && !((List<?>) rawItems).isEmpty())
                ? (List<Map<String, Object>>) rawItems
                : List.of(legacyLine(args));

        BigDecimal total = BigDecimal.ZERO;
        BigDecimal costOfGoods = BigDecimal.ZERO;
        List<String> lineDescriptions = new ArrayList<>();
        List<String> stockAlerts = new ArrayList<>();

        for (Map<String, Object> entry : lines) {
            LineResult r = processOrderLine(
                    str(entry, "itemName", "Item"),
                    dec(entry, "quantity", BigDecimal.ONE),
                    str(entry, "unit", ""),
                    dec(entry, "totalPrice", BigDecimal.ZERO));
            total = total.add(r.total());
            costOfGoods = costOfGoods.add(r.cost());
            lineDescriptions.add(r.description());
            if (r.alert() != null) stockAlerts.add(r.alert());
        }

        // Udhaar orders default to nothing paid up front; anything else defaults to fully paid
        BigDecimal advance = dec(args, "advancePaid", "UDHAAR".equals(paymentMode) ? BigDecimal.ZERO : total);
        BigDecimal due = total.subtract(advance).max(BigDecimal.ZERO);
        boolean hasDue = due.signum() > 0;
        String combinedSummary = String.join(", ", lineDescriptions);

        if (hasDue) {
            postLedger(customer, "CREDIT_ADDED", due, "Order: " + combinedSummary);
        }

        BigDecimal orderProfit = total.subtract(costOfGoods);
        String resolvedMode = !paymentMode.isEmpty() ? paymentMode : (hasDue ? "UDHAAR" : "PAID");

        ShopOrder order = orderRepo.save(ShopOrder.builder()
                .customer(customer)
                .itemSummary(combinedSummary)
                .customSpecs(customSpecs)
                .totalAmount(total)
                .advancePaid(advance)
                .balanceDue(due)
                .costOfGoodsSold(costOfGoods)
                .profit(orderProfit)
                .paymentMode(resolvedMode)
                .deliveryDate(today().plusDays(1))
                .status("PENDING")
                .build());

        logNote("Order #" + order.getId() + ": " + customer.getName() + " bought " + combinedSummary
                + " for ₹" + total + " [Paid ₹" + advance + ", Due ₹" + due + ", Profit ₹" + orderProfit + "]");

        boolean waSent = false;
        if (sendBill) {
            waSent = whatsAppService.sendOrderReceiptWithUpi(
                    customer.getName(),
                    customer.getPhone(),
                    combinedSummary,
                    total,
                    advance,
                    due,
                    activePhone
            );
        }

        return Map.of(
                "status", "success",
                "orderId", order.getId(),
                "customer", customer.getName(),
                "items", combinedSummary,
                "totalAmount", total,
                "balanceDue", due,
                "orderProfit", orderProfit,
                "whatsAppBillSent", waSent,
                "stockAlert", String.join(" | ", stockAlerts)
        );
    }

    @Transactional
    public Map<String, Object> updateOrderStatus(Long orderId, String newStatus, String targetOwnerPhone) {
        ShopOrder order = orderRepo.findById(orderId)
                .orElseThrow(() -> new RuntimeException("Order not found: " + orderId));
        order.setStatus(newStatus.toUpperCase());
        orderRepo.save(order);

        String who = order.getCustomer() != null ? order.getCustomer().getName() : "Walk-in Customer";
        logNote("Order #" + orderId + " (" + who + ") marked " + order.getStatus());

        if ("READY".equalsIgnoreCase(newStatus) || "DELIVERED".equalsIgnoreCase(newStatus)) {
            String msg = String.format(
                    "📦 *VaniKhata Order Update*\n" +
                            "Namaste *%s*, your order *#%d (%s)* is now *%s*.\n" +
                            "Balance Due: ₹%s",
                    who, order.getId(), order.getItemSummary(), order.getStatus(), order.getBalanceDue()
            );
            whatsAppService.sendTextMessage(phoneOrOwner(targetOwnerPhone), msg);
        }

        return Map.of("status", "success", "orderId", orderId, "newStatus", order.getStatus());
    }

    @Transactional
    public Map<String, Object> deleteOrder(Long orderId) {
        ShopOrder order = orderRepo.findById(orderId)
                .orElseThrow(() -> new RuntimeException("Order not found: " + orderId));
        Customer c = order.getCustomer();
        if (c != null && order.getBalanceDue().signum() > 0) {
            c.setUdhaarBalance(c.getUdhaarBalance().subtract(order.getBalanceDue()).max(BigDecimal.ZERO));
            customerRepo.save(c);
        }
        orderRepo.delete(order);
        return Map.of("status", "success", "deletedOrderId", orderId);
    }

    // ==================== 3. CUSTOMER UDHAAR & LEDGER ====================

    @Transactional
    public Map<String, Object> updateUdhaarLedger(Map<String, Object> args) {
        String activePhone = resolvePhone(args);
        String customerName = str(args, "customerName", "Customer");
        // Accepts both "type" (CREDIT_GIVEN / PAYMENT_RECEIVED) and "txnType" (CREDIT_ADDED / PAYMENT_RECEIVED)
        String rawType = str(args, "type", str(args, "txnType", "PAYMENT_RECEIVED"));
        String normalizedType = "PAYMENT_RECEIVED".equalsIgnoreCase(rawType) ? "PAYMENT_RECEIVED" : "CREDIT_ADDED";
        BigDecimal amount = dec(args, "amount", BigDecimal.ZERO);
        String note = str(args, "note", "Ledger entry");

        Customer customer = findOrCreateCustomer(customerName, activePhone);
        postLedger(customer, normalizedType, amount, note);

        logNote("Udhaar ledger (" + normalizedType + "): " + customer.getName() + " ₹" + amount
                + " (Updated due: ₹" + customer.getUdhaarBalance() + ")");

        return Map.of(
                "status", "success",
                "customer", customer.getName(),
                "txnType", normalizedType,
                "amount", amount,
                "updatedUdhaarBalance", customer.getUdhaarBalance()
        );
    }

    /** Read-only lookup: an unknown name no longer creates a customer. */
    public Map<String, Object> getCustomerBalance(Map<String, Object> args) {
        String customerName = str(args, "customerName", "Customer");
        return customerRepo.findFirstByNameContainingIgnoreCase(customerName)
                .map(c -> Map.<String, Object>of(
                        "status", "success",
                        "customer", c.getName(),
                        "udhaarBalance", c.getUdhaarBalance()))
                .orElseGet(() -> Map.<String, Object>of(
                        "status", "not_found",
                        "customer", customerName,
                        "udhaarBalance", BigDecimal.ZERO,
                        "message", "No customer found named " + customerName));
    }

    public Map<String, Object> sendUdhaarPaymentReminders(Map<String, Object> args) {
        String activePhone = resolvePhone(args);
        BigDecimal minBalance = dec(args, "minBalance", BigDecimal.ZERO);

        List<Customer> debtors = customerRepo.findByUdhaarBalanceGreaterThanOrderByUdhaarBalanceDesc(minBalance);
        if (debtors.isEmpty()) {
            return Map.of("status", "success", "customersNotified", 0, "message", "No pending udhaar above ₹" + minBalance);
        }

        String summary = debtors.stream()
                .map(c -> "• *" + c.getName() + "*: ₹" + c.getUdhaarBalance())
                .collect(Collectors.joining("\n", "", "\n"));

        String nudgeMsg = String.format(
                "🔔 *VaniKhata Udhaar Recovery Alert*\n" +
                        "Namaste! Polite payment reminders queued for customers owing above ₹%s:\n\n%s\n" +
                        "_Reply or tap to settle via UPI / Cash._",
                minBalance, summary
        );

        boolean sent = whatsAppService.sendTextMessage(activePhone, nudgeMsg);
        return Map.of(
                "status", sent ? "success" : "failed",
                "customersNotified", debtors.size(),
                "targetPhone", activePhone,
                "preview", nudgeMsg
        );
    }

    // ==================== 4. UNIVERSAL RECORDS, REMINDERS & REPORTS ====================

    @Transactional
    public Map<String, Object> logUniversalBusinessRecord(Map<String, Object> args) {
        String category = str(args, "businessCategory", "Custom Shop");
        String recordType = str(args, "recordType", "Entry");
        String entityName = str(args, "entityName", "Walk-in");
        String summary = str(args, "summary", "");
        BigDecimal amount = dec(args, "amount", BigDecimal.ZERO);

        String attrsJson = "{}";
        try {
            if (args.get("attributes") != null) {
                attrsJson = OBJECT_MAPPER.writeValueAsString(args.get("attributes"));
            }
        } catch (Exception e) {
            log.warn("Could not serialize attributes; storing empty JSON", e);
        }

        UniversalRecord saved = universalRecordRepo.save(UniversalRecord.builder()
                .businessCategory(category)
                .recordType(recordType)
                .entityName(entityName)
                .summary(summary)
                .dynamicAttributesJson(attrsJson)
                .amount(amount)
                .build());

        logNote(category + " [" + recordType + "] for " + entityName + ": " + summary
                + (amount.signum() > 0 ? " (₹" + amount + ")" : ""));

        return Map.of(
                "status", "success",
                "recordId", saved.getId(),
                "category", category,
                "recordType", recordType,
                "entityName", entityName,
                "summary", summary,
                "amount", amount
        );
    }

    @Transactional
    public Map<String, Object> deleteUniversalRecord(Long id) {
        universalRecordRepo.deleteById(id);
        return deleted(id);
    }

    @Transactional
    public Map<String, Object> scheduleReminder(Map<String, Object> args) {
        String taskTitle = str(args, "taskTitle", "Shop Reminder");
        LocalDateTime remindTime = LocalDateTime.parse(str(args, "remindAtIso", now().plusMinutes(5).toString()));
        String activePhone = resolvePhone(args);

        ScheduledReminder reminder = reminderRepo.save(ScheduledReminder.builder()
                .taskTitle(taskTitle)
                .remindAt(remindTime)
                .targetPhone(activePhone)
                .status("PENDING")
                .build());

        logNote("Scheduled reminder: '" + taskTitle + "' for " + remindTime);

        return Map.of(
                "status", "success",
                "reminderId", reminder.getId(),
                "taskTitle", taskTitle,
                "scheduledFor", remindTime.toString(),
                "targetPhone", activePhone
        );
    }

    @Transactional
    public Map<String, Object> deleteReminder(Long id) {
        reminderRepo.deleteById(id);
        return deleted(id);
    }

    @Transactional
    public Map<String, Object> generateAndSendDailyReport() {
        return generateAndSendDailyReport(Map.of());
    }

    @Transactional
    public Map<String, Object> generateAndSendDailyReport(Map<String, Object> args) {
        String activePhone = resolvePhone(args);

        List<ShopOrder> orders = todaysOrders();
        List<Customer> debtors = customerRepo.findByUdhaarBalanceGreaterThanOrderByUdhaarBalanceDesc(BigDecimal.ZERO);
        List<InventoryItem> lowStock = lowStockItems();

        BigDecimal totalSales = revenue(orders);
        BigDecimal totalCost = cogs(orders);
        BigDecimal netProfit = totalSales.subtract(totalCost);
        BigDecimal cashCollected = sum(orders, ShopOrder::getAdvancePaid);
        BigDecimal newUdhaar = sum(orders, ShopOrder::getBalanceDue);
        BigDecimal totalMarketUdhaar = sum(debtors, Customer::getUdhaarBalance);

        String profitLine = netProfit.signum() >= 0
                ? "📈 *Today's Net Profit:* +₹" + netProfit
                : "📉 *Today's Net Loss:* -₹" + netProfit.abs();

        String topDebtorsText = bullets(
                debtors.stream().limit(3).map(VaniKhataService::debtorLine).toList(), "None 🎉");
        String lowStockText = bullets(stockLabels(lowStock), "All stock healthy ✅");

        String dateStr = today().format(DateTimeFormatter.ofPattern("dd MMM yyyy"));
        String report = String.format(
                "📊 *VaniKhata Daily Business Report*\n" +
                        "📅 *Date:* %s\n" +
                        "━━━━━━━━━━━━━━━━━━━━\n" +
                        "💰 *Today's Total Sales:* ₹%s (%d orders)\n" +
                        "%s\n" +
                        "💵 *Cash / UPI Collected:* ₹%s\n" +
                        "📒 *New Udhaar Added:* ₹%s\n" +
                        "🏦 *Total Pending Market Udhaar:* ₹%s\n\n" +
                        "⏳ *Top Pending Dues:*\n%s\n\n" +
                        "⚠️ *Low Stock Alerts:*\n%s\n" +
                        "━━━━━━━━━━━━━━━━━━━━\n" +
                        "_Powered by VaniKhata Voice AI_",
                dateStr, totalSales, orders.size(), profitLine, cashCollected, newUdhaar, totalMarketUdhaar, topDebtorsText, lowStockText
        );

        DailySummary daily = summaryFor(today());
        daily.setEodDigest(report);
        daily.setTotalSales(totalSales);
        daily.setNetProfit(netProfit);
        daily.setUpdatedAt(now());
        dailySummaryRepo.save(daily);

        boolean sent = whatsAppService.sendTextMessage(activePhone, report);
        return Map.of(
                "status", sent ? "success" : "failed",
                "targetPhone", activePhone,
                "reportPreview", report,
                "totalSales", totalSales,
                "todayPurchaseCost", totalCost,
                "netProfit", netProfit,
                "cashCollected", cashCollected,
                "newUdhaar", newUdhaar
        );
    }

    public Map<String, Object> getDashboardSnapshot() {
        List<ShopOrder> orders = todaysOrders();
        BigDecimal todaySales = revenue(orders);
        BigDecimal todayCost = cogs(orders);

        return Map.of(
                "kpis", Map.of(
                        "todaySales", todaySales,
                        "todayCost", todayCost,
                        "todayProfit", todaySales.subtract(todayCost),
                        "todayCash", sum(orders, ShopOrder::getAdvancePaid),
                        "totalUdhaar", sum(customerRepo.findAll(), Customer::getUdhaarBalance),
                        "todayOrderCount", orders.size()
                ),
                "orders", orderRepo.findTop15ByOrderByCreatedAtDesc(),
                "customers", customerRepo.findAllByOrderByUdhaarBalanceDesc(),
                "inventory", inventoryRepo.findAllByOrderByItemNameAsc(),
                "transactions", ledgerRepo.findTop15ByOrderByCreatedAtDesc(),
                "universalRecords", universalRecordRepo.findTop15ByOrderByCreatedAtDesc(),
                "reminders", reminderRepo.findTop10ByOrderByRemindAtAsc(),
                "dailySummaries", dailySummaryRepo.findTop14ByOrderBySummaryDateDesc()
        );
    }

    /** Today's revenue vs. purchase cost, for voice and UI profit/loss queries. */
    public Map<String, Object> getProfitLossSummary(Map<String, Object> args) {
        List<ShopOrder> orders = todaysOrders();
        BigDecimal totalRevenue = revenue(orders);
        BigDecimal totalCost = cogs(orders);
        BigDecimal netProfit = totalRevenue.subtract(totalCost);

        return Map.of(
                "status", "success",
                "orderCount", orders.size(),
                "todaySales", totalRevenue,
                "todayPurchaseCost", totalCost,
                "netProfitOrLoss", netProfit,
                "outcome", netProfit.signum() >= 0 ? "PROFIT" : "LOSS"
        );
    }

    // ==================== 5. DAILY SUMMARY & HISTORY ====================

    @Transactional
    public Map<String, Object> appendDailyContext(Map<String, Object> args) {
        String note = str(args, "note", "");
        if (note.isEmpty()) {
            return Map.of("status", "ignored", "message", "Empty note");
        }

        DailySummary daily = summaryFor(today());

        String entry = "[" + now().format(DateTimeFormatter.ofPattern("hh:mm a")) + "] " + note;
        String existing = daily.getConversationNotes() == null ? "" : daily.getConversationNotes();
        daily.setConversationNotes(existing.isEmpty() ? entry : existing + "\n" + entry);
        daily.setInteractionCount((daily.getInteractionCount() == null ? 0 : daily.getInteractionCount()) + 1);
        daily.setUpdatedAt(now());

        List<ShopOrder> orders = todaysOrders();
        BigDecimal sales = revenue(orders);
        daily.setTotalSales(sales);
        daily.setNetProfit(sales.subtract(cogs(orders)));

        DailySummary saved = dailySummaryRepo.save(daily);
        return Map.of(
                "status", "success",
                "date", saved.getSummaryDate().toString(),
                "interactionCount", saved.getInteractionCount()
        );
    }

    public Map<String, Object> getHistoricalDaySummary(Map<String, Object> args) {
        String dateStr = str(args, "dateIso", "");

        if (dateStr.isEmpty()) {
            List<DailySummary> recent = dailySummaryRepo.findTop14ByOrderBySummaryDateDesc();
            return Map.of("status", "success", "daysCount", recent.size(), "summaries", recent);
        }

        LocalDate targetDate = LocalDate.parse(dateStr);
        return dailySummaryRepo.findBySummaryDate(targetDate)
                .map(s -> Map.<String, Object>of(
                        "status", "success",
                        "date", s.getSummaryDate().toString(),
                        "totalSales", s.getTotalSales() != null ? s.getTotalSales() : BigDecimal.ZERO,
                        "netProfit", s.getNetProfit() != null ? s.getNetProfit() : BigDecimal.ZERO,
                        "interactionCount", s.getInteractionCount() != null ? s.getInteractionCount() : 0,
                        "conversationNotes", s.getConversationNotes() != null ? s.getConversationNotes() : "",
                        "eodDigest", s.getEodDigest() != null ? s.getEodDigest() : ""))
                .orElseGet(() -> Map.<String, Object>of(
                        "status", "not_found",
                        "date", targetDate.toString(),
                        "message", "No recorded summary found for " + targetDate));
    }

    // ==================== 6. PROACTIVE MORNING BRIEFING & UPI COLLECTION ====================

    public Map<String, Object> getMorningBriefing(String targetOwnerPhone, boolean sendWhatsApp) {
        Optional<DailySummary> yesterday = dailySummaryRepo.findBySummaryDate(today().minusDays(1));
        BigDecimal ySales = yesterday.map(DailySummary::getTotalSales).orElse(BigDecimal.ZERO);
        BigDecimal yProfit = yesterday.map(DailySummary::getNetProfit).orElse(BigDecimal.ZERO);

        List<InventoryItem> lowStock = lowStockItems();
        List<String> lowStockLabels = stockLabels(lowStock);

        List<Customer> debtors = customerRepo.findByUdhaarBalanceGreaterThanOrderByUdhaarBalanceDesc(BigDecimal.ZERO)
                .stream().limit(3).toList();

        List<Map<String, Object>> topDebtors = debtors.stream()
                .map(c -> Map.<String, Object>of(
                        "name", c.getName(),
                        "phone", c.getPhone() != null ? c.getPhone() : "",
                        "pendingBalance", c.getUdhaarBalance(),
                        "upiLink", whatsAppService.buildUpiPaymentLink(c.getUdhaarBalance(), "Udhaar - " + c.getName())))
                .toList();

        boolean waSent = false;
        if (sendWhatsApp) {
            List<String> debtorLines = debtors.stream().map(VaniKhataService::debtorLine).toList();

            String brief = String.format(
                    "☀️ *Suprabhat! %s Morning Briefing*\n\n" +
                            "📈 *Yesterday's Performance:*\n" +
                            "• Sales: ₹%s | Net Profit: ₹%s\n\n" +
                            "⚠️ *Reorder Alerts (%d items):*\n%s\n\n" +
                            "💰 *Priority Udhaar Collections:*\n%s\n",
                    whatsAppService.getStoreUpiName(), ySales, yProfit,
                    lowStock.size(), bullets(lowStockLabels, "All stock levels healthy!"),
                    bullets(debtorLines, "Zero pending udhaar!")
            );
            waSent = whatsAppService.sendTextMessage(phoneOrOwner(targetOwnerPhone), brief);
        }

        return Map.of(
                "status", "success",
                "yesterdaySales", ySales,
                "yesterdayNetProfit", yProfit,
                "lowStockCount", lowStock.size(),
                "lowStockItems", lowStockLabels,
                "topUdhaarDebtors", topDebtors,
                "whatsAppDispatched", waSent
        );
    }

    public Map<String, Object> sendUdhaarUpiReminder(String customerName, String targetOwnerPhone) {
        Optional<Customer> customerOpt = customerRepo.findFirstByNameContainingIgnoreCase(customerName.trim());
        if (customerOpt.isEmpty()) {
            return Map.of("status", "error", "message", "Customer not found: " + customerName);
        }

        Customer customer = customerOpt.get();
        BigDecimal due = Optional.ofNullable(customer.getUdhaarBalance()).orElse(BigDecimal.ZERO);
        if (due.signum() <= 0) {
            return Map.of("status", "success", "message", customer.getName() + " has no pending udhaar balance.");
        }

        String upiLink = whatsAppService.buildUpiPaymentLink(due, "Udhaar Payment - " + customer.getName());
        String qrUrl = whatsAppService.buildUpiQrImageUrl(upiLink);

        String reminderText = String.format(
                "🙏 Namaste *%s*,\n\n" +
                        "This is a gentle reminder from *%s* regarding your pending khata balance of *₹%s*.\n\n" +
                        "📲 *Tap to Pay via UPI (GPay / PhonePe / Paytm):*\n%s\n\n" +
                        "📷 *Or Scan UPI QR:*\n%s\n\n" +
                        "Thank you! 🙏",
                customer.getName(), whatsAppService.getStoreUpiName(), plain(due), upiLink, qrUrl
        );

        String recipient = Optional.ofNullable(customer.getPhone())
                .filter(p -> !p.isBlank())
                .orElseGet(() -> phoneOrOwner(targetOwnerPhone));

        boolean sent = whatsAppService.sendTextMessage(recipient, reminderText);

        return Map.of(
                "status", sent ? "sent" : "failed",
                "customer", customer.getName(),
                "pendingBalance", due,
                "upiPaymentLink", upiLink,
                "upiQrUrl", qrUrl
        );
    }
}