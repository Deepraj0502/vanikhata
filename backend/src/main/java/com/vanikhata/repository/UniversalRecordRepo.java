package com.vanikhata.repository;

import com.vanikhata.entity.UniversalRecord;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface UniversalRecordRepo extends JpaRepository<UniversalRecord, Long> {
    List<UniversalRecord> findTop15ByOrderByCreatedAtDesc();
}