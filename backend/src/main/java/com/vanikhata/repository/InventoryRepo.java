package com.vanikhata.repository;

import com.vanikhata.entity.InventoryItem;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface InventoryRepo extends JpaRepository<InventoryItem, Long> {
    Optional<InventoryItem> findFirstByItemNameContainingIgnoreCase(String itemName);
    List<InventoryItem> findByItemNameContainingIgnoreCase(String itemName);
    List<InventoryItem> findAllByOrderByItemNameAsc();
}