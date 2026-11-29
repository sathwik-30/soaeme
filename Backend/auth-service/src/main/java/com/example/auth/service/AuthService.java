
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

    public AuthService(
            UserRepository users,
            PasswordEncoder encoder,
            JwtService jwtService) {

        this.users = users;
        this.encoder = encoder;
        this.jwtService = jwtService;
    }

    // User Registration
    @Transactional
    public String register(RegisterRequest request) {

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