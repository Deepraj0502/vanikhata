package com.vanikhata.repository;

import com.vanikhata.entity.LedgerTxn;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface LedgerRepo extends JpaRepository<LedgerTxn, Long> {
    List<LedgerTxn> findByCreatedAtBetween(LocalDateTime start, LocalDateTime end);
    List<LedgerTxn> findTop15ByOrderByCreatedAtDesc();
}