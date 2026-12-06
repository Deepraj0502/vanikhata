package com.vanikhata.repository;

import com.vanikhata.entity.DailySummary;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface DailySummaryRepo extends JpaRepository<DailySummary, Long> {
    Optional<DailySummary> findBySummaryDate(LocalDate summaryDate);
    List<DailySummary> findTop14ByOrderBySummaryDateDesc();
}