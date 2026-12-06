package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.math.BigDecimal;

@Entity
@Table(name = "inventory_items")
@Data @NoArgsConstructor @AllArgsConstructor @Builder
public class InventoryItem {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String itemName;

    @Column(nullable = false)
    private String unit; // g, kg, litre, ml, dozen, pcs, boxes, rolls, packs

    @Column(nullable = false, precision = 12, scale = 3)
    private BigDecimal stockQty;

    @Builder.Default
    @Column(precision = 12, scale = 3)
    private BigDecimal lowStockThreshold = BigDecimal.valueOf(5);

    @Builder.Default
    @Column(precision = 12, scale = 2)
    private BigDecimal costPrice = BigDecimal.ZERO; // Purchase cost per unit

    @Builder.Default
    @Column(precision = 12, scale = 2)
    private BigDecimal unitPrice = BigDecimal.ZERO; // Selling price per unit
}