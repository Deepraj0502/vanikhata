package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "ledger_transactions")
@Data @NoArgsConstructor @AllArgsConstructor @Builder
public class LedgerTxn {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "customer_id")
    private Customer customer;

    private String txnType; // CREDIT_ADDED or PAYMENT_RECEIVED
    private BigDecimal amount;
    private String note;

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}