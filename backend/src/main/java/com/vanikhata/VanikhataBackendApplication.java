package com.vanikhata;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class VanikhataBackendApplication {

	public static void main(String[] args) {
		SpringApplication.run(VanikhataBackendApplication.class, args);
	}
}
