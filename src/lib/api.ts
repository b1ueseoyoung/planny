import type { PredictRequest, PredictResponse } from "@planny/core/types";
import { mockPredict } from "@planny/core/predict/mock";

/** 일정 예측 요청. 로그인하지 않았거나 서버에 닿지 못하면 브라우저에서 규칙 기반 예측으로 대신한다. */
export async function fetchPrediction(req: PredictRequest): Promise<PredictResponse> {
  try {
    const res = await fetch("/api/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    });
    if (res.status === 401) {
      return {
        prediction: mockPredict(req),
        source: "mock",
        notice: "로그인하면 AI 예측을 쓸 수 있어요. 지금은 기기 안에서 규칙 기반으로 예측했어요.",
      };
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as PredictResponse;
  } catch {
    return {
      prediction: mockPredict(req),
      source: "mock",
      notice: "서버에 연결하지 못해 규칙 기반 예측을 보여줘요.",
    };
  }
}
