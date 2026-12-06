package com.vanikhata.repository;

import com.vanikhata.entity.ShopOrder;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface OrderRepo extends JpaRepository<ShopOrder, Long> {
    List<ShopOrder> findByCreatedAtBetweenOrderByCreatedAtDesc(LocalDateTime start, LocalDateTime end);
    List<ShopOrder> findTop15ByOrderByCreatedAtDesc();
}