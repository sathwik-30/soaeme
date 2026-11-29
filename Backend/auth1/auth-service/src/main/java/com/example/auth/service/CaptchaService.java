package com.example.auth.service;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Service;

@Service
public class CaptchaService {

    private static final long VALIDITY_SECONDS = 300;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Challenge> challenges = new ConcurrentHashMap<>();

    public Map<String, String> createChallenge() {
        cleanupExpired();

        int first = random.nextInt(9) + 1;
        int second = random.nextInt(9) + 1;
        String captchaId = UUID.randomUUID().toString();

        challenges.put(
                captchaId,
                new Challenge(first + second, Instant.now().getEpochSecond() + VALIDITY_SECONDS)
        );

        return Map.of(
                "captchaId", captchaId,
                "question", first + " + " + second
        );
    }

    public void validate(String captchaId, String answer) {
        if (captchaId == null || answer == null
                || captchaId.isBlank() || answer.isBlank()) {
            throw new IllegalArgumentException("Please solve the CAPTCHA.");
        }

        Challenge challenge = challenges.remove(captchaId);
        if (challenge == null || challenge.expiresAt() < Instant.now().getEpochSecond()) {
            throw new IllegalArgumentException("CAPTCHA expired or invalid. Please try again.");
        }

        if (!String.valueOf(challenge.answer()).equals(answer.trim())) {
            throw new IllegalArgumentException("Incorrect CAPTCHA answer. Please try again.");
        }
    }

    private void cleanupExpired() {
        long now = Instant.now().getEpochSecond();
        challenges.entrySet().removeIf(entry -> entry.getValue().expiresAt() < now);
    }

    private record Challenge(int answer, long expiresAt) {
    }
}
