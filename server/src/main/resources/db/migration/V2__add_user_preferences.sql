-- 사용자 보조 설정(고정 지출·달별 맞춤 예산·절약 목표·제외 카테고리)을 멀티 기기 동기화하기 위한 jsonb 컬럼
ALTER TABLE users
    ADD COLUMN preferences jsonb NOT NULL
        DEFAULT '{"fixedExpenses":[],"monthlyBudgets":{},"savedGoals":{},"excludedCategories":[]}'::jsonb;
