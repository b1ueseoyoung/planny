package com.planny.server.account;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;

record AiUsageRefundRequest(@NotNull UUID usageId) {}
