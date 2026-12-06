package com.vanikhata.config;

import com.vanikhata.entity.*;
import com.vanikhata.repository.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Component
@RequiredArgsConstructor
public class DataSeeder implements CommandLineRunner {

    private final CustomerRepo customerRepo;
    private final InventoryRepo inventoryRepo;
    private final DailySummaryRepo dailySummaryRepo;
    private final ReminderRepo reminderRepo;

    @Value("${whatsapp.owner-phone}")
    private String ownerPhone;

    @Override
    public void run(String... args) {
        if (inventoryRepo.count() == 0) {
            inventoryRepo.saveAll(List.of(
                    InventoryItem.builder()
                            .itemName("Indrayani Basmati Rice")
                            .unit("kg")
                            .stockQty(BigDecimal.valueOf(35.0))
                            .lowStockThreshold(BigDecimal.valueOf(10.0))
                            .costPrice(BigDecimal.valueOf(68.00))
                            .unitPrice(BigDecimal.valueOf(85.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Toor Dal Premium")
                            .unit("kg")
                            .stockQty(BigDecimal.valueOf(18.5))
                            .lowStockThreshold(BigDecimal.valueOf(5.0))
                            .costPrice(BigDecimal.valueOf(132.00))
                            .unitPrice(BigDecimal.valueOf(160.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Refined Sugar")
                            .unit("kg")
                            .stockQty(BigDecimal.valueOf(42.0))
                            .lowStockThreshold(BigDecimal.valueOf(10.0))
                            .costPrice(BigDecimal.valueOf(38.00))
                            .unitPrice(BigDecimal.valueOf(46.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Ashirvaad Atta")
                            .unit("kg")
                            .stockQty(BigDecimal.valueOf(25.0))
                            .lowStockThreshold(BigDecimal.valueOf(8.0))
                            .costPrice(BigDecimal.valueOf(42.00))
                            .unitPrice(BigDecimal.valueOf(52.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Fortune Sunflower Oil")
                            .unit("litre")
                            .stockQty(BigDecimal.valueOf(4.0)) // Low stock alert!
                            .lowStockThreshold(BigDecimal.valueOf(6.0))
                            .costPrice(BigDecimal.valueOf(118.00))
                            .unitPrice(BigDecimal.valueOf(140.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Amul Taaza Milk")
                            .unit("litre")
                            .stockQty(BigDecimal.valueOf(3.5)) // Low stock alert!
                            .lowStockThreshold(BigDecimal.valueOf(5.0))
                            .costPrice(BigDecimal.valueOf(50.00))
                            .unitPrice(BigDecimal.valueOf(56.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Farm Fresh Eggs")
                            .unit("dozen")
                            .stockQty(BigDecimal.valueOf(8.0))
                            .lowStockThreshold(BigDecimal.valueOf(3.0))
                            .costPrice(BigDecimal.valueOf(66.00))
                            .unitPrice(BigDecimal.valueOf(84.00))
                            .build(),
                    InventoryItem.builder()
                            .itemName("Parle-G Gold Biscuit")
                            .unit("pcs")
                            .stockQty(BigDecimal.valueOf(24.0))
                            .lowStockThreshold(BigDecimal.valueOf(10.0))
                            .costPrice(BigDecimal.valueOf(8.00))
                            .unitPrice(BigDecimal.valueOf(10.00))
                            .build()
            ));
        }

        if (customerRepo.count() == 0) {
            customerRepo.saveAll(List.of(
                    Customer.builder()
                            .name("Amit Sharma")
                            .phone(ownerPhone)
                            .udhaarBalance(BigDecimal.valueOf(1250.00))
                            .build(),
                    Customer.builder()
                            .name("Ramesh Kulkarni")
                            .phone(ownerPhone)
                            .udhaarBalance(BigDecimal.valueOf(640.00))
                            .build(),
                    Customer.builder()
                            .name("Sunita Joshi")
                            .phone(ownerPhone)
                            .udhaarBalance(BigDecimal.valueOf(320.00))
                            .build(),
                    Customer.builder()
                            .name("Vikas Patil")
                            .phone(ownerPhone)
                            .udhaarBalance(BigDecimal.ZERO)
                            .build()
            ));
        }

        if (dailySummaryRepo.count() == 0) {
            LocalDate yesterday = LocalDate.now().minusDays(1);
            dailySummaryRepo.save(DailySummary.builder()
                    .summaryDate(yesterday)
                    .totalSales(BigDecimal.valueOf(4850.00))
                    .netProfit(BigDecimal.valueOf(920.00))
                    .interactionCount(6)
                    .conversationNotes(
                            "[10:15 AM] Sold 10 kg Indrayani Basmati Rice to Ramesh Kulkarni (₹850, Paid).\n" +
                                    "[01:40 PM] Amit Sharma took monthly ration (Toor Dal + Atta) worth ₹1250 on udhaar.\n" +
                                    "[06:20 PM] Wholesale distributor delivered 20 kg Sugar at ₹38/kg purchase rate.\n" +
                                    "[08:45 PM] Low stock warning noted for Fortune Sunflower Oil."
                    )
                    .build());
        }

        if (reminderRepo.count() == 0) {
            reminderRepo.save(ScheduledReminder.builder()
                    .taskTitle("Order 2 boxes Fortune Sunflower Oil & Amul Milk from distributor")
                    .remindAt(LocalDateTime.now().plusHours(4))
                    .targetPhone(ownerPhone)
                    .status("PENDING")
                    .build());
        }
    }
}