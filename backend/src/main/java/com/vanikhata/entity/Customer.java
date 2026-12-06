package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "customers")
@Data @NoArgsConstructor @AllArgsConstructor @Builder
public class Customer {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    private String phone;

    @Builder.Default
    private BigDecimal udhaarBalance = BigDecimal.ZERO;

    @Builder.Default
    private LocalDateTime updatedAt = LocalDateTime.now();
}