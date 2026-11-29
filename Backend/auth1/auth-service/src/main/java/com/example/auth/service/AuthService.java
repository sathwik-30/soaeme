package com.example.auth.service;

import java.security.SecureRandom;
import java.time.LocalDateTime;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.auth.dto.LoginRequest;
import com.example.auth.dto.RegisterRequest;
import com.example.auth.dto.VerifyOtpRequest;
import com.example.auth.entity.PendingRegistration;
import com.example.auth.entity.User;
import com.example.auth.repository.PendingRegistrationRepository;
import com.example.auth.repository.UserRepository;
import com.example.auth.security.JwtService;

@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository users;
    private final PendingRegistrationRepository pendingUsers;
    private final PasswordEncoder encoder;
    private final JwtService jwtService;
    private final JavaMailSender mailSender;
    private final CaptchaService captchaService;
    private final SecureRandom random = new SecureRandom();

    @Value("${spring.mail.username:}")
    private String sender;

    @Value("${spring.mail.password:}")
    private String mailPassword;

    public AuthService(UserRepository users, PendingRegistrationRepository pendingUsers,
            PasswordEncoder encoder, JwtService jwtService, JavaMailSender mailSender,
            CaptchaService captchaService) {
        this.users = users;
        this.pendingUsers = pendingUsers;
        this.encoder = encoder;
        this.jwtService = jwtService;
        this.mailSender = mailSender;
        this.captchaService = captchaService;
    }

    @Transactional
    public String register(RegisterRequest request) {
        captchaService.validate(request.getCaptchaId(), request.getCaptchaAnswer());
        String username = request.getUsername().trim();
        String email = request.getEmail().trim().toLowerCase();

        if (users.existsByEmail(email)) {
            throw new RuntimeException("Email already registered. Please log in.");
        }
        if (users.existsByUsername(username)) {
            throw new RuntimeException("Username already exists. Please choose another username.");
        }

        PendingRegistration pending = pendingUsers.findByEmail(email)
                .orElseGet(PendingRegistration::new);

        if (pendingUsers.existsByUsername(username)
                && (pending.getId() == null || !username.equals(pending.getUsername()))) {
            throw new RuntimeException("Username is already used by another pending registration.");
        }

        pending.setEmail(email);
        pending.setUsername(username);
        pending.setPassword(encoder.encode(request.getPassword()));

        String otp = prepareOtp(pending);
        pendingUsers.save(pending);
        sendOtpEmail(pending, otp);

        return "Verification OTP sent to " + mask(email)
                + ". Your account will be created only after you enter the correct OTP.";
    }

    @Transactional
    public String resendOtp(String rawEmail) {
        String email = rawEmail.trim().toLowerCase();
        PendingRegistration pending = pendingUsers.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("No pending registration found"));

        if (pending.getLastSentAt() != null
                && pending.getLastSentAt().plusSeconds(60).isAfter(LocalDateTime.now())) {
            throw new RuntimeException("Please wait 60 seconds before requesting another OTP");
        }

        String otp = prepareOtp(pending);
        pendingUsers.save(pending);
        sendOtpEmail(pending, otp);
        return "A new OTP has been sent.";
    }

    @Transactional(noRollbackFor = RuntimeException.class)
    public String verifyOtp(VerifyOtpRequest request) {
        String email = request.getEmail().trim().toLowerCase();
        PendingRegistration pending = pendingUsers.findByEmail(email)
                .orElseThrow(() -> new RuntimeException("No pending registration found"));

        if (pending.getExpiresAt().isBefore(LocalDateTime.now())) {
            throw new RuntimeException("OTP expired. Please register again.");
        }
        if (pending.getAttempts() >= 5) {
            throw new RuntimeException("Too many incorrect attempts. Register again.");
        }
        if (!encoder.matches(request.getOtp(), pending.getOtpHash())) {
            pending.setAttempts(pending.getAttempts() + 1);
            pendingUsers.save(pending);
            throw new RuntimeException("Incorrect OTP");
        }
        if (users.existsByUsername(pending.getUsername()) || users.existsByEmail(email)) {
            throw new RuntimeException("Username or email already registered");
        }

        User user = new User(pending.getUsername(), pending.getPassword(), "USER");
        user.setEmail(email);
        user.setEmailVerified(true);
        users.save(user);
        pendingUsers.delete(pending);
        return "Email verified. Account created successfully. You can now log in.";
    }

    public String login(LoginRequest request) {
        captchaService.validate(request.getCaptchaId(), request.getCaptchaAnswer());
        User user = users.findByUsername(request.getUsername().trim())
                .orElseThrow(() -> new RuntimeException("Invalid username or password"));

        if (!encoder.matches(request.getPassword(), user.getPassword())) {
            throw new RuntimeException("Invalid username or password");
        }

        if (!user.isEmailVerified() || user.getEmail() == null || user.getEmail().isBlank()) {
            throw new RuntimeException("Email verification is required before logging in. Please register and verify your email.");
        }

        return jwtService.generateToken(user.getUsername(), user.getRole());
    }

    private String prepareOtp(PendingRegistration pending) {
        String otp = String.format("%06d", random.nextInt(1_000_000));
        pending.setOtpHash(encoder.encode(otp));
        pending.setExpiresAt(LocalDateTime.now().plusMinutes(5));
        pending.setLastSentAt(LocalDateTime.now());
        pending.setAttempts(0);
        return otp;
    }

    private void sendOtpEmail(PendingRegistration pending, String otp) {
        if (sender == null || sender.isBlank() || mailPassword == null || mailPassword.isBlank()) {
            throw new IllegalStateException(
                    "Gmail SMTP is not configured. Set MAIL_USERNAME and MAIL_PASSWORD in the Auth Service environment, then restart it.");
        }

        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(sender);
        message.setTo(pending.getEmail());
        message.setSubject("ParkGrid email verification OTP");
        message.setText("Hello " + pending.getUsername()
                + ",\n\nYour ParkGrid verification OTP is: " + otp
                + "\n\nThis code expires in 5 minutes. Enter it on the ParkGrid registration page to create your account."
                + "\nDo not share this code with anyone.\n\nParkGrid Team");

        try {
            mailSender.send(message);
            log.info("Registration OTP email accepted by SMTP for {}", mask(pending.getEmail()));
        } catch (MailException ex) {
            log.error("Failed to send ParkGrid registration OTP email. Check SMTP credentials and Gmail App Password.", ex);
            throw new IllegalStateException(
                    "Gmail could not send the verification email. Check MAIL_USERNAME, MAIL_PASSWORD and the Auth Service console logs.");
        }
    }

    private String mask(String email) {
        int at = email.indexOf('@');
        if (at <= 0) return "***";
        return email.substring(0, Math.min(2, at)) + "***" + email.substring(at);
    }
}
