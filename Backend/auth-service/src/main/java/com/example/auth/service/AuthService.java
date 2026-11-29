
package com.example.auth.service;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.auth.dto.LoginRequest;
import com.example.auth.dto.RegisterRequest;
import com.example.auth.entity.User;
import com.example.auth.repository.UserRepository;
import com.example.auth.security.JwtService;

@Service
public class AuthService {

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwtService;
    private final CaptchaService captchaService;

    public AuthService(
            UserRepository users,
            PasswordEncoder encoder,
            JwtService jwtService,
            CaptchaService captchaService) {

        this.users = users;
        this.encoder = encoder;
        this.jwtService = jwtService;
        this.captchaService = captchaService;
    }

    // User Registration
    @Transactional
    public String register(RegisterRequest request) {

        captchaService.validate(request.getCaptchaId(), request.getCaptchaAnswer());
        String username = request.getUsername().trim();

        if (users.existsByUsername(username)) {
            throw new IllegalArgumentException(
                    "Username already exists. Please choose another username.");
        }

        User user = new User(
                username,
                encoder.encode(request.getPassword()),
                "USER"
        );

        users.save(user);

        return "Registration successful. You can now log in.";
    }

    // User Login
    public String login(LoginRequest request) {

        captchaService.validate(request.getCaptchaId(), request.getCaptchaAnswer());
        User user = users.findByUsername(request.getUsername().trim())
                .orElseThrow(() ->
                        new IllegalArgumentException("Invalid username or password"));

        if (!encoder.matches(request.getPassword(), user.getPassword())) {
            throw new IllegalArgumentException("Invalid username or password");
        }

        return jwtService.generateToken(
                user.getUsername(),
                user.getRole()
        );
    }
}