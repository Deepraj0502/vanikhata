package com.vanikhata.scheduler;

import com.vanikhata.entity.ScheduledReminder;
import com.vanikhata.repository.ReminderRepo;
import com.vanikhata.service.VaniKhataService;
import com.vanikhata.service.WhatsAppService;
import lombok.RequiredArgsConstructor;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;

@Component
@RequiredArgsConstructor
public class DailyReportScheduler {

    private final VaniKhataService service;
    private final ReminderRepo reminderRepo;
    private final WhatsAppService whatsAppService;

    @Scheduled(cron = "0 30 21 * * *", zone = "Asia/Kolkata")
    public void sendNightlySummary() {
        service.generateAndSendDailyReport();
    }

    @Scheduled(fixedRate = 30000)
    public void dispatchDueReminders() {
        List<ScheduledReminder> dueList = reminderRepo
                .findByStatusAndRemindAtLessThanEqual("PENDING", LocalDateTime.now());

        for (ScheduledReminder rem : dueList) {
            String msg = String.format(
                    "⏰ *VaniKhata Reminder*\n" +
                            "Namaste! Scheduled task alert:\n" +
                            "• *Task:* %s\n" +
                            "• *Time:* %s",
                    rem.getTaskTitle(),
                    rem.getRemindAt().format(DateTimeFormatter.ofPattern("dd MMM, hh:mm a"))
            );
            boolean sent = whatsAppService.sendTextMessage(rem.getTargetPhone(), msg);
            if (sent) {
                rem.setStatus("SENT");
                reminderRepo.save(rem);
            }
        }
    }
}