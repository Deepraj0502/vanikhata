package com.vanikhata.repository;

import com.vanikhata.entity.ScheduledReminder;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;
import java.util.List;

public interface ReminderRepo extends JpaRepository<ScheduledReminder, Long> {
    List<ScheduledReminder> findByStatusAndRemindAtLessThanEqual(String status, LocalDateTime now);
    List<ScheduledReminder> findTop10ByOrderByRemindAtAsc();
}