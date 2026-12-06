package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "universal_records")
@Data @NoArgsConstructor @AllArgsConstructor @Builder
public class UniversalRecord {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String businessCategory; // e.g., Salon, Tailor, Garage, Tiffin, General
    private String recordType;       // e.g., Booking, ServiceJob, Expense, Reminder
    private String entityName;       // Customer name, vehicle no., or vendor
    private String summary;          // Human-readable summary

    @Column(columnDefinition = "TEXT")
    private String dynamicAttributesJson; // Stores any arbitrary key-value pairs as JSON

    @Builder.Default
    private BigDecimal amount = BigDecimal.ZERO;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}