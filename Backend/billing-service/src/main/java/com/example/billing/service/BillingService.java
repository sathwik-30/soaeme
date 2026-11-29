package com.example.billing.service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.billing.entity.Bill;
import com.example.billing.repository.BillRepository;

@Service
public class BillingService 
{
    private final BillRepository billRepository;

    public BillingService(BillRepository billRepository) 
    {
        this.billRepository = billRepository;
    }

    /**
     * Create one bill per booking. If a request is retried after a network
     * timeout, return the existing bill instead of creating a duplicate.
     */
    @Transactional
    public Bill createBill(Bill bill) {
        if (bill.getBookingId() == null || bill.getBookingId() <= 0) {
            throw new IllegalArgumentException("A valid booking ID is required");
        }
        if (bill.getUsername() == null || bill.getUsername().isBlank()) {
            throw new IllegalArgumentException("A username is required");
        }
        if (bill.getAmount() < 0 || !Double.isFinite(bill.getAmount())) {
            throw new IllegalArgumentException("Bill amount cannot be negative or invalid");
        }

        return billRepository.findFirstByBookingIdOrderByIdDesc(bill.getBookingId())
                .map(existing -> {
                    if (!existing.getUsername().equalsIgnoreCase(bill.getUsername().trim())) {
                        throw new IllegalStateException("Booking already has a bill for a different user");
                    }
                    return existing;
                })
                .orElseGet(() -> {
                    bill.setId(null);
                    bill.setUsername(bill.getUsername().trim());
                    // A new booking must never inherit a fixed/default fee.
                    // The booking service calculates the actual amount at checkout.
                    bill.setAmount(0.0);
                    bill.setPaymentStatus("PENDING");
                    return billRepository.save(bill);
                });
    }

    /**
     * Update the newest bill associated with a booking at checkout.
     * Zero-rupee bills are valid for parking durations of one hour or less.
     */
    @Transactional
    public Bill updateBillAmount(Long bookingId, double amount) {
        if (bookingId == null || bookingId <= 0) {
            throw new IllegalArgumentException("A valid booking ID is required");
        }
        if (amount < 0 || !Double.isFinite(amount)) {
            throw new IllegalArgumentException("Bill amount cannot be negative or invalid");
        }

        Bill bill = billRepository.findFirstByBookingIdOrderByIdDesc(bookingId)
                .orElseThrow(() -> new IllegalArgumentException("Bill not found for booking"));
        bill.setAmount(roundCurrency(amount));
        return billRepository.save(bill);
    }

    @Transactional(readOnly = true)
    public List<Bill> getAllBills() {
        return latestBillPerBooking(billRepository.findAllByOrderByIdDesc());
    }

    @Transactional(readOnly = true)
    public Bill getBillById(Long id) {
        return billRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Bill not found"));
    }

    @Transactional(readOnly = true)
    public List<Bill> getBillsByUsername(String username) {
        if (username == null || username.isBlank()) {
            throw new IllegalArgumentException("Authenticated username is required");
        }
        return latestBillPerBooking(billRepository.findByUsernameOrderByIdDesc(username));
    }

    @Transactional
    public Bill updatePaymentStatus(Long id, String status) {
        if (status == null || status.isBlank()) {
            throw new IllegalArgumentException("Payment status is required");
        }
        String normalized = status.trim().toUpperCase(Locale.ROOT);
        if (!List.of("PENDING", "PAID", "FAILED", "REFUNDED").contains(normalized)) {
            throw new IllegalArgumentException("Invalid payment status");
        }

        Bill bill = getBillById(id);
        bill.setPaymentStatus(normalized);
        return billRepository.save(bill);
    }

    @Transactional
    public void deleteBill(Long id) {
        if (!billRepository.existsById(id)) {
            throw new IllegalArgumentException("Bill not found");
        }
        billRepository.deleteById(id);
    }

    private List<Bill> latestBillPerBooking(List<Bill> billsNewestFirst) {
        Map<Long, Bill> latestByBooking = new LinkedHashMap<>();
        for (Bill bill : billsNewestFirst) {
            if (bill.getBookingId() != null) {
                latestByBooking.putIfAbsent(bill.getBookingId(), bill);
            } else {
                latestByBooking.put(Long.MIN_VALUE + bill.getId(), bill);
            }
        }
        return new ArrayList<>(latestByBooking.values());
    }

    private double roundCurrency(double amount) {
        return Math.round(amount * 100.0) / 100.0;
    }
}
