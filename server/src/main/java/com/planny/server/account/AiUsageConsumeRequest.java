package com.planny.server.account;

import jakarta.validation.constraints.NotNull;

record AiUsageConsumeRequest(@NotNull AiUsageFeature feature) {}
