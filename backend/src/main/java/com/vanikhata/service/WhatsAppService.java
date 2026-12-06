package com.vanikhata.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

@Service
public class WhatsAppService {

    @Value("${whatsapp.api-version:v21.0}")
    private String apiVersion;

    @Value("${whatsapp.phone-number-id}")
    private String phoneNumberId;

    @Value("${whatsapp.access-token}")
    private String accessToken;

    @Value("${whatsapp.owner-phone}")
    private String defaultOwnerPhone;

    @Value("${store.upi-id:shreeganeshkirana@upi}")
    private String storeUpiId;

    @Value("${store.upi-name:Shree Ganesh Kirana}")
    private String storeUpiName;

    private final RestTemplate restTemplate = new RestTemplate();

    public String getStoreUpiName() {
        return storeUpiName;
    }

    public String buildUpiPaymentLink(BigDecimal amount, String note) {
        String encodedName = URLEncoder.encode(storeUpiName, StandardCharsets.UTF_8);
        String encodedNote = URLEncoder.encode(note, StandardCharsets.UTF_8);
        return String.format(
            "upi://pay?pa=%s&pn=%s&am=%s&cu=INR&tn=%s",
            storeUpiId,
            encodedName,
            amount.stripTrailingZeros().toPlainString(),
            encodedNote
        );
    }

    public String buildUpiQrImageUrl(String upiDeepLink) {
        String encodedUpi = URLEncoder.encode(upiDeepLink, StandardCharsets.UTF_8);
        return "https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=" + encodedUpi;
    }

    public boolean sendTextMessage(String recipientPhone, String messageBody) {
        String target = (recipientPhone != null && !recipientPhone.isBlank())
                ? recipientPhone.replaceAll("[^0-9]", "")
                : defaultOwnerPhone;

        String url = String.format("https://graph.facebook.com/%s/%s/messages", apiVersion, phoneNumberId);

        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(accessToken);

        Map<String, Object> payload = Map.of(
            "messaging_product", "whatsapp",
            "to", target,
            "type", "text",
            "text", Map.of(
                "preview_url", true,
                "body", messageBody
            )
        );

        try {
            ResponseEntity response = restTemplate.postForEntity(
                url,
                new HttpEntity<>(payload, headers),
                Map.class
            );
            return response.getStatusCode().is2xxSuccessful();
        } catch (Exception e) {
            System.err.println("WhatsApp send failed: " + e.getMessage());
            return false;
        }
    }

    public boolean sendOrderReceiptWithUpi(
            String customerName,
            String customerPhone,
            String itemsSummary,
            BigDecimal totalAmount,
            BigDecimal paidAmount,
            BigDecimal balanceDue,
            String fallbackOwnerPhone
    ) {
        String targetPhone = (customerPhone != null && !customerPhone.isBlank())
                ? customerPhone
                : fallbackOwnerPhone;

        StringBuilder msg = new StringBuilder();
        msg.append("🧾 *").append(storeUpiName).append(" — Digital Receipt*\n")
           .append("Customer: *").append(customerName).append("*\n")
           .append("Items: ").append(itemsSummary).append("\n")
           .append("Total Bill: ₹").append(totalAmount).append("\n")
           .append("Paid: ₹").append(paidAmount).append("\n");

        if (balanceDue != null && balanceDue.compareTo(BigDecimal.ZERO) > 0) {
            String upiLink = buildUpiPaymentLink(balanceDue, "VaniKhata Bill - " + customerName);
            String qrUrl = buildUpiQrImageUrl(upiLink);

            msg.append("⚠️ *Pending Udhaar: ₹").append(balanceDue).append("*\n\n")
               .append("📲 *Pay Instantly via UPI (GPay / PhonePe / Paytm):*\n")
               .append(upiLink).append("\n\n")
               .append("📷 *Scan UPI QR Code:*\n")
               .append(qrUrl);
        } else {
            msg.append("✅ *Status: PAID IN FULL*\nThank you for shopping with us!");
        }

        return sendTextMessage(targetPhone, msg.toString());
    }
}