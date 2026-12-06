package com.vanikhata.repository;

import com.vanikhata.entity.Customer;
import org.springframework.data.jpa.repository.JpaRepository;
import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

public interface CustomerRepo extends JpaRepository<Customer, Long> {
    Optional<Customer> findFirstByNameContainingIgnoreCase(String name);
    List<Customer> findByUdhaarBalanceGreaterThanOrderByUdhaarBalanceDesc(BigDecimal amount);
    List<Customer> findAllByOrderByUdhaarBalanceDesc();
}