package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Entity
@Table(name = "daily_summaries")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class DailySummary {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private LocalDate summaryDate;

    @Column(columnDefinition = "TEXT")
    private String conversationNotes; // Appended after each interaction/tool call

    @Column(columnDefinition = "TEXT")
    private String eodDigest;         // Finalized EOD report snapshot

    @Builder.Default
    @Column(precision = 12, scale = 2)
    private BigDecimal totalSales = BigDecimal.ZERO;

    @Builder.Default
    @Column(precision = 12, scale = 2)
    private BigDecimal netProfit = BigDecimal.ZERO;

    @Builder.Default
    private Integer interactionCount = 0;

    @Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now();
}