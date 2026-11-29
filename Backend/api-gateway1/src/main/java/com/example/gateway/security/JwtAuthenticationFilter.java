package com.example.gateway.security;

import java.util.Locale;

import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;

import reactor.core.publisher.Mono;

/**
 * Central JWT boundary for all downstream services.
 * Business services trust identity headers only when their ports are not exposed
 * directly to untrusted clients.
 */
@Component
public class JwtAuthenticationFilter implements GlobalFilter, Ordered {

    private final JwtService jwtService;

    public JwtAuthenticationFilter(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @Override
    public int getOrder() {
        return -100;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        String path = exchange.getRequest().getURI().getPath();
        HttpMethod method = exchange.getRequest().getMethod();

        if (isPublic(path) || method == HttpMethod.OPTIONS) {
            return chain.filter(exchange);
        }

        String authorization = exchange.getRequest().getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (authorization == null || !authorization.startsWith("Bearer ")) {
            return unauthorized(exchange);
        }

        String token = authorization.substring(7).trim();
        if (token.isEmpty()) {
            return unauthorized(exchange);
        }

        final String username;
        final String role;
        try {
            username = jwtService.extractUsername(token);
            role = jwtService.extractRole(token);
            if (username == null || username.isBlank() || role == null || role.isBlank()) {
                return unauthorized(exchange);
            }
        } catch (Exception ex) {
            return unauthorized(exchange);
        }

        String normalizedRole = role.toUpperCase(Locale.ROOT).replace("ROLE_", "");
        if (!isAllowed(path, method, normalizedRole)) {
            exchange.getResponse().setStatusCode(HttpStatus.FORBIDDEN);
            return exchange.getResponse().setComplete();
        }

        ServerHttpRequest request = exchange.getRequest().mutate()
                .headers(headers -> {
                    headers.remove("X-Username");
                    headers.remove("X-Role");
                    headers.set("X-Username", username);
                    headers.set("X-Role", normalizedRole);
                })
                .build();

        return chain.filter(exchange.mutate().request(request).build());
    }

    private boolean isPublic(String path) {
        return "/auth/login".equals(path)
                || "/auth/register".equals(path)
                || path.startsWith("/actuator/health")
                || "/error".equals(path);
    }

    private boolean isAllowed(String path, HttpMethod method, String role) {
        if ("ADMIN".equals(role)) {
            return !path.startsWith("/billing/internal/");
        }

        if (!"USER".equals(role)) {
            return false;
        }

        if (path.startsWith("/parking/")) {
            return HttpMethod.GET.equals(method) && "/parking/slots".equals(path);
        }

        if (path.startsWith("/bookings/")) {
            return !HttpMethod.GET.equals(method) || path.equals("/bookings/my");
        }

        if (path.startsWith("/billing/")) {
            return HttpMethod.GET.equals(method) && "/billing/my".equals(path);
        }

        return false;
    }

    private Mono<Void> unauthorized(ServerWebExchange exchange) {
        exchange.getResponse().setStatusCode(HttpStatus.UNAUTHORIZED);
        return exchange.getResponse().setComplete();
    }
}
