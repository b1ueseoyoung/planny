package com.planny.server.account;

import java.util.UUID;
import org.jspecify.annotations.Nullable;

record AiUsageConsumeResponse(boolean allowed, @Nullable UUID usageId, AiUsageSummary summary) {}
