package com.vanikhata.entity;

import jakarta.persistence.*;
import lombok.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "scheduled_reminders")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class ScheduledReminder {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String taskTitle;

    @Column(nullable = false)
    private LocalDateTime remindAt;

    private String targetPhone;

    @Builder.Default
    private String status = "PENDING"; // PENDING or SENT

    @Builder.Default
    private LocalDateTime createdAt = LocalDateTime.now();
}